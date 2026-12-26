# Tomato Live architecture

```mermaid
flowchart LR
  C[Customer and restaurant] --> A[Express API]
  P[Mock payment provider] --> A
  R[Rider] --> A
  A --> DB[(PostgreSQL)]
  A --> G[(Redis GEO and heartbeats)]
  DB --> O[Outbox poller]
  O --> Q[BullMQ on Redis]
  Q --> W[Dispatch and timeout workers]
  W --> DB
  W --> G
  W --> E[Redis Pub/Sub]
  A --> E
  E --> S[SSE gateway]
  S --> C
  A --> T[Support tools]
  T --> DB
  T --> G
```

## Source of truth

PostgreSQL stores users, their restaurant or rider profiles, orders, order events, payments, webhook receipts, dispatch offers and outbox events. A customer and idempotency key identify one order. Its request hash detects conflicting retries. An order has one payment and at most one rider. Multiple dispatch offers preserve the attempt history.

Redis stores short-lived rider presence, last positions, job data and support counters. A GEO entry can outlive the heartbeat. Dispatch checks heartbeat keys in a pipeline before considering candidates. A rider must be active, online and below capacity at assignment.

## Order and payment races

Order changes and payment events lock the same order row before reading payment state. This serializes acceptance, payment and cancellation. A unique provider event ID is claimed in the transaction. Validation failure rolls back the receipt so a corrected retry can run. A successful payment followed by cancellation and a cancellation followed by late success both create a refund request. Terminal payment states resist stale failure events.

The READY transaction updates status, writes history and inserts an ORDER_READY outbox row. A poller publishes to BullMQ after commit. Retries can publish again, so job IDs and transactional checks make workers safe to repeat. Recovery scans for overdue offers and unassigned orders. Refund rows are kept separate from dispatch jobs.

## Concurrent dispatch

1. Redis returns riders in distance order within the configured radius. The worker skips inactive, full and recently tried riders. It prefers candidates with room for pending offers, falling back to the nearest eligible candidate if every slot has an offer.
2. The worker locks the order and checks status, assignment and existing offers before creating a pending offer. A delayed job handles expiration. A recently expired rider has a two-minute cooldown for that order.
3. Acceptance locks the order first and checks ownership and deadline. A conditional SQL update increments activeOrders only below capacity. The order assignment and offer acceptance must both succeed in that transaction. A final expiration check can still roll back the reservation. Repeating an accepted offer returns the original assignment.
4. Expiration takes the same order lock. A late request cannot win just because the timer job ran late. Delivery decrements the capacity counter in the status transaction.

## Tracking and support

SSE connections are local to each API process. Redis Pub/Sub distributes rider and order changes across processes. Events can be missed during disconnection. Initial snapshots and 15-second refreshes reconcile with PostgreSQL and Redis. Slow or disconnected clients can reconnect. Before pickup the ETA includes the trip to the restaurant and a two-minute buffer. After pickup it uses the remaining distance. The calculation multiplies great-circle distance by 1.3 and assumes 20 km/h. Stale positions yield no live ETA.

Support uses the same ownership-checked tracking snapshot. Gemini may select an allowlisted operation. Its free-form text and arguments are discarded. The answer uses the observed order stage and ETA. Delay classification identifies acceptance, preparation, assignment, pickup, missing location, transit or a terminal state.

## Scaling trade-offs

Multiple processes can share PostgreSQL and Redis. Row locks serialize competing writes for one order while other orders progress independently. Pending offer counts are advisory and can race. Only the conditional reservation enforces capacity. At higher load, monitor queue lag, database pool waits, SSE connections and Redis memory. Separate queue storage from disposable location data if memory pressure grows. Persistent GEO entries for retired riders need periodic cleanup.
