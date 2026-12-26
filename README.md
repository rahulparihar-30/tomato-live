# Tomato Live

Tomato Live takes an order from payment to delivery. The Express API, BullMQ workers and SSE gateway run in one Node process with PostgreSQL and Redis. See [the architecture and race handling](ARCHITECTURE.md).

## Run locally

Use Node.js 24, npm and Docker Compose. In a fresh checkout, run these commands in PowerShell. Keep an existing .env if you already have one.

```powershell
npm ci
docker compose up -d
if (!(Test-Path .env)) {
    $key = node -p "require('node:crypto').randomBytes(32).toString('hex')"
    (Get-Content .env.example) -replace '^JWT_SECRET=$', "JWT_SECRET=$key" | Set-Content .env -Encoding utf8
}
npm run migrate
npm run build
npm start
```

The build generates the Prisma client. For development, run `npm run dev` after generation. The API listens on port 5000 by default. Check [readiness](http://localhost:5000/health/ready), open [Swagger UI](http://localhost:5000/docs/) or download [OpenAPI JSON](http://localhost:5000/openapi.json).

## Test logins and walkthrough

Evaluation uses fresh bearer tokens. With ENABLE_EVAL_ENDPOINTS=true, send this JSON to POST /api/eval/actors. Use the returned token for each role in Swagger's Authorize box. Public registration only creates customers. Admin accounts require separate provisioning.

```json
{"riders":2,"restaurants":1,"customers":1,"near":{"lat":12.9116,"lng":77.6389},"rider_capacity":2}
```

1. With the customer token, call POST /api/orders with a new Idempotency-Key and the restaurant ID. For example, use `{"restaurantId":"<restaurant UUID>","total":456,"deliveryLatitude":12.918,"deliveryLongitude":77.645}`. An identical retry returns the original order. A conflicting body returns 409.
2. Open GET /api/orders/{id}/track with the customer's Authorization header. For a streaming client use `curl -N -H "Authorization: Bearer <token>" http://localhost:5000/api/orders/<id>/track`. Expect snapshot, status and location events. Reconnect for a fresh snapshot after a disconnect.
3. Send a signed payment callback as shown below. With the restaurant token, post `{"status":"ACCEPTED"}` then `{"status":"READY"}` to /api/orders/{id}/status.
4. Each rider posts `{"lat":12.9116,"lng":77.6389}` to /api/riders/{id}/location every five seconds. After 60 seconds of silence the rider goes offline. Poll GET /api/riders/{id}/offers and POST /api/riders/{id}/offers/{offerId}/accept within 30 seconds.
5. The assigned rider posts PICKED_UP and DELIVERED to the order status endpoint. A customer can cancel while PLACED. The restaurant can cancel before READY.
6. With the customer or admin token, POST `{"orderId":"<order UUID>","question":"Why is my order late?"}` to /api/support/ask. The response includes status, answer, ETA, the selected tool and a delayReason code. Codes describe the observed stage or missing telemetry. No promised delivery time or traffic feed is available to establish an actual lateness cause.

### Mock provider

POST /api/payments/webhook accepts JSON up to 64 KB. Sign the exact body bytes with the timestamp prefix. This example runs from the project directory after replacing the order ID. The amount must equal the order total.

```sh
node --input-type=module -e '
import "dotenv/config";
import {randomUUID, createHmac} from "node:crypto";
const body = JSON.stringify({id:randomUUID(),type:"payment.succeeded",data:{order_id:"<order UUID>",amount:456}});
const t = Math.floor(Date.now()/1000);
const sig = createHmac("sha256",process.env.PAYMENT_WEBHOOK_SECRET).update(t+"."+body).digest("hex");
const res = await fetch(process.env.TEST_API_URL+"/api/payments/webhook",{method:"POST",body,headers:{"Content-Type":"application/json","X-Signature":"t="+t+",v1="+sig}});
console.log(res.status,await res.json());'
```

The allowed clock difference defaults to 300 seconds. A repeated event is acknowledged once per request with duplicate=true after its first commit. A changed payload with the same ID returns 409. A failed payment can later succeed. Paid cancellations leave a refund request pending until the mock provider sends payment.refunded. No funds move.

## Tests and simulator

Keep the API running and use a second terminal with the same database, webhook secret and TEST_API_URL. Use a dedicated database and Redis instance. Tests and simulations create persistent actors and orders, and outstanding offers can affect later runs. Use the default offer timeout for the expiration test.

```powershell
npm test
npm run simulate
$env:SIM_ORDERS=300
npm run simulate
```

The simulator defaults to 200 orders and 100 riders. SIM_RIDERS and SIM_ORDERS accept 1 to 1000. It pings every five seconds, signs payments, polls offers, accepts and completes deliveries, and fails on duplicate assignment or timeout. The simulation accelerates travel by completing pickups and deliveries immediately.

## Deployment

Use an always-on Node web service, PostgreSQL 16 and Redis 7 with noeviction and persistence. Supply the variables from [.env.example](.env.example) through the host's secret settings. Use private database URLs, a newly generated JWT secret and the platform's PORT. Build with `npm ci --include=dev && npm run build`, run `npm run migrate` once per release with the Prisma CLI available, then run `npm start`. Route health checks to /health/ready. Disable proxy buffering for SSE and allow idle times longer than 15 seconds.

The public mock secret and actor creation endpoint belong only on an isolated evaluation deployment with synthetic data. For other environments disable ENABLE_EVAL_ENDPOINTS and replace the mock secret. Verify /docs, /health/ready and an authenticated tracking stream on the public URL before submission.

## Feature status and AI usage

M1 through M7 cover JWT roles, order transitions, Redis GEO, dispatch, live tracking, payments and support. G1 and G2 cover concurrency tests and simulation. Additional features include pending-offer-aware dispatch and a per-user support limit of 30 requests per minute. Capacity can exceed one, but there is no shared-route optimizer.

ChatGPT helped plan modules and review implementation choices. Codex completed payment processing, support, documentation, tests and the simulator and ran local checks. At runtime, set GEMINI_API_KEY in .env and restart the server to enable [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling). GEMINI_MODEL defaults to gemini-3.1-flash-lite. The question text is sent to the provider, so avoid sensitive information. Without a key or on provider failure, local rules select the tool. The server controls order access and renders facts from the current snapshot. Tests mock the external model.
