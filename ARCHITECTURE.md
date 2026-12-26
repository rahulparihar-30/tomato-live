# Tomato Live architecture

Tomato Live assigns a rider when a restaurant marks an order ready. The API saves the status change and dispatch request in one PostgreSQL transaction. A background worker finds a rider after the transaction commits. The rider claims the order through a separate HTTP request.

## System diagram

The [Node.js server](src/server.ts) runs the Express API, server-sent events (SSE) gateway and background workers in one process. Arrows show the direction of requests or messages.

```mermaid
flowchart TB
    Customer[Customer] -->|Orders and questions| API
    Restaurant[Restaurant] -->|Order status| API
    Rider[Rider] -->|Location, offers and acceptance| API
    Provider[Mock payment provider] -->|Signed webhook| API

    subgraph Service[Tomato Live]
        API[Express API]
        Poller[Outbox and recovery workers]
        Worker[Dispatch and expiration worker]
        SSE[SSE gateway]
        Support[Support tools]
    end

    API -->|Transactions| PG[(PostgreSQL)]
    Poller -->|Read pending work| PG
    Poller -->|Enqueue| Queue
    Queue -->|BullMQ jobs| Worker
    Worker -->|Create or expire offers| PG
    Worker -->|Schedule timeout or retry| Queue
    Worker -->|Find nearby riders| Geo
    API -->|Update position and heartbeat| Geo
    API -->|Publish changes| Events
    Events --> SSE
    SSE -->|Snapshots and updates| Customer
    API --> Support
    Support -->|Question for tool selection| Gemini[Gemini]
    Support -->|Read order| PG
    Support -->|Read live position| Geo

    subgraph Redis[Shared Redis instance]
        Geo[GEO index and presence]
        Queue[Job queues]
        Events[Pub/Sub channels]
    end
```

## Data model

The diagram shows all nine models in the [Prisma schema](prisma/schema.prisma). The lines represent database foreign keys. Webhook receipts and outbox records carry identifiers in their data, so they appear separately.

```mermaid
erDiagram
    User ||--o{ Restaurant : owns
    User ||--o| Rider : has
    User ||--o{ Order : places
    Restaurant ||--o{ Order : prepares
    Rider o|--o{ Order : delivers
    Order ||--o| Payment : has
    Order ||--o{ OrderEvent : records
    Order ||--o{ DispatchOffer : generates
    Rider ||--o{ DispatchOffer : receives
    WebhookEvent {
        string id PK
        string providerEventId UK
        string type
        json payload
        datetime processedAt
    }
    OutboxEvent {
        string id PK
        string aggregateId
        string eventType
        string status
        int attempts
        datetime availableAt
    }
```

| Tables | What they store and enforce |
| --- | --- |
| `users`, `restaurants`, `riders` | A user has a unique email and a role. A restaurant has an owner and pickup coordinates. A rider profile belongs to one unique user and tracks capacity and active orders. |
| `orders` | Each order has a customer, restaurant, delivery coordinates, total, lifecycle timestamps and an optional rider. The unique pair `(customerId, idempotencyKey)` prevents duplicate creation. The request hash detects a changed payload on retry. |
| `payments` | Order creation also creates a pending payment. A unique `orderId` allows at most one payment per order. Both monetary amounts use `DECIMAL(12,2)`. |
| `order_events` | Each entry records the previous and new status, optional actor and timestamp. An index on order ID and creation time supports timeline queries. |
| `dispatch_offers` | Each attempt links a rider and an order with an expiry time and optional acceptance time. Historical offers remain available after expiration. |
| `webhook_events` | A unique provider event ID deduplicates callbacks. The signed payload contains the order ID and amount. |
| `outbox_events` | The aggregate ID identifies the order. Event type, status, attempt count, next available time and last error support delivery and retries. |

The [SQL migration](prisma/migrations/20261222110124_init_schema/migration.sql) adds three safeguards beyond the Prisma model declarations. Two partial unique indexes allow at most one pending offer and one accepted offer per order. A check constraint requires positive rider capacity and keeps `activeOrders` between zero and capacity. Apply the migrations to preserve these guarantees.

Redis holds the latest rider coordinates, a 60-second heartbeat, last-seen timestamps, BullMQ jobs, Pub/Sub channels and support rate counters. A GEO entry can outlive the heartbeat, so dispatch checks presence before offering work.

## Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED: Payment succeeded
    PLACED --> CANCELLED: Customer or restaurant cancels
    ACCEPTED --> CANCELLED: Restaurant cancels
    ACCEPTED --> READY: Restaurant finishes preparation
    READY --> PICKED_UP: Assigned rider collects food
    PICKED_UP --> DELIVERED: Rider completes delivery
    CANCELLED --> [*]
    DELIVERED --> [*]
```

The diagram shows the customer, restaurant and rider workflow. Admins can perform transitions subject to the [state machine](src/modules/orders/order.state-machine.ts) and service checks. **Assignment leaves the order in READY.** Accepting a dispatch offer sets the rider ID and assignment timestamp. Pickup advances the order to PICKED_UP.

### What happens if two requests race?

1. **Payment and cancellation.** The [webhook handler](src/modules/payments/payment.service.ts) claims the provider event ID and locks the order in one transaction. Status changes take the same order lock. Whichever operation observes both cancellation and successful payment records the refund request. A signed refund callback completes it. A validation failure rolls back the event receipt.
2. **Two workers dispatch the same order.** The READY transaction writes the order, history and an ORDER_READY outbox event together. A poller enqueues the job after commit. The [dispatch service](src/modules/dispatch/dispatch.service.ts) locks the order and rechecks assignment and pending offers before creating an offer.
3. **One rider accepts several orders.** Each acceptance reserves a slot with a conditional update where `activeOrders < capacity`. Reservation, assignment and offer acceptance commit together. A failed check rolls back the slot. Delivery releases it.
4. **Acceptance races expiration.** Both paths lock the order. Acceptance checks the deadline again when updating the offer. A delayed timeout job cannot extend the 30-second window. A retry of a successful acceptance returns the existing assignment.

## Tracking and AI support

The [tracking service](src/modules/tracking/tracking.service.ts) verifies customer ownership or admin access before fetching a rider's position. SSE sends an initial snapshot, then status and location events. Every 15 seconds the gateway refreshes the snapshot to recover from missed Pub/Sub messages.

Before pickup, ETA covers the rider-to-restaurant and restaurant-to-customer legs plus two minutes for pickup. After pickup, only the remaining leg counts. The [estimator](src/modules/tracking/eta.service.ts) multiplies straight-line distance by 1.3 and assumes 20 km/h. A missing or stale position yields no live estimate.

The [support service](src/modules/support/support.service.ts) reads the same authorized snapshot. Gemini receives the question and selects `getOrderStatus`, `getDeliveryETA` or `explainDelay`. The server ignores generated arguments and free-form answers. It derives status, location, ETA and the delay category from the snapshot. Local rules select a tool if Gemini is unavailable. A missing rider assignment is observable. Traffic conditions and restaurant staffing are unknown.

## Design trade-offs

| Choice | Benefit | Cost and mitigation |
| --- | --- | --- |
| One Node.js process | A single deployment runs HTTP, SSE and workers. | A restart interrupts all three. Clients reconnect for fresh snapshots. Separate workers if queue load starts affecting API latency. |
| Transactional outbox and BullMQ | A committed READY order survives a queue outage. | Polling adds latency and publishing can repeat. Workers recheck state. A recovery scan runs every 10 seconds for overdue offers and unassigned READY orders without pending offers. |
| Row locks and conditional updates | Independent orders can progress concurrently while competing claims serialize. | A popular rider can become a point of contention. Keep network calls outside assignment transactions and monitor lock waits. |
| Distance ranking with pending-offer counts | Dispatch spreads bursts across available riders within the default 5 km radius. | The nearest rider may already have several offers. Counts can change before acceptance, so the database enforces capacity. |
| Shared Redis and SSE | Fast proximity searches and one-way live updates keep frequent location writes out of PostgreSQL. | Pub/Sub has no replay and old GEO entries persist. Refresh snapshots, expire presence and plan cleanup for retired riders. Queue durability also depends on Redis persistence. |
| Constrained Gemini tool selection | Customers can ask natural-language questions while the application controls order facts. | The provider adds latency and receives question text. A five-second timeout and local routing keep support available. |

See the [README](README.md) for setup, credentials, API examples and the simulator. The [integration tests](tests/integration) exercise dispatch races, capacity limits, offer expiry, payment retries, tracking and access control.
