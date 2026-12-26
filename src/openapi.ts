import { z } from "zod";
import { registerSchema, loginSchema } from "./modules/auth/auth.validation.js";
import { createActorsSchema } from "./modules/eval/eval.validation.js";
import { createOrderSchema, updateOrderStatusSchema } from "./modules/orders/order.validation.js";
import { updateLocationSchema } from "./modules/riders/rider.validation.js";
import { paymentWebhookSchema } from "./modules/payments/payment.validation.js";

const uuid = z.uuid();
const order = z.object({ id: uuid, status: z.string(), total: z.number() }).loose();
const actor = z.object({ id: uuid, token: z.string() });
const actors = z.object({
    customers: z.array(actor), restaurants: z.array(actor),
    riders: z.array(actor.extend({ capacity: z.number() }))
});
const login = z.object({ success: z.boolean(), data: z.object({ token: z.string() }).loose() });
const error = z.object({ success: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).loose() });
const json = (schema: z.ZodType) => ({ "application/json": { schema: z.toJSONSchema(schema, { target: "draft-2020-12" }) } });
const header = (name: string, description: string) => ({ name, in: "header", description, required: true, schema: { type: "string" } });

function endpoint(summary: string, options: {
    input?: z.ZodType; output?: z.ZodType; public?: boolean; ids?: string[];
    header?: ReturnType<typeof header>; created?: boolean; stream?: boolean; replay?: boolean;
} = {}) {
    const success = {
        description: options.stream ? "SSE events: snapshot, location, status, server_shutdown" : "Success",
        content: options.stream ? { "text/event-stream": { schema: { type: "string" } } } : json(options.output ?? z.looseObject({}))
    };
    return {
        summary, security: options.public ? [] : [{ bearerAuth: [] }],
        parameters: [
            ...(options.ids ?? []).map(name => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } })),
            ...(options.header ? [options.header] : [])
        ],
        ...(options.input && { requestBody: { required: true, content: json(options.input) } }),
        responses: {
            [options.created ? "201" : "200"]: success,
            ...(options.replay && { "200": { ...success, description: "Idempotent replay" } }),
            default: { description: "Request failed", content: json(error) }
        }
    };
}

const id = ["id"];
export const openapi = {
    openapi: "3.1.0",
    info: { title: "Tomato Live", version: "1.0.0", description: "Use an actor token with Authorize. Order and rider IDs are UUIDs." },
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
    paths: {
        "/health/live": { get: endpoint("Process liveness", { public: true }) },
        "/health/ready": { get: endpoint("PostgreSQL and Redis readiness", { public: true }) },
        "/api/auth/register": { post: endpoint("Register a customer", { public: true, input: registerSchema, output: login, created: true }) },
        "/api/auth/login": { post: endpoint("Sign in", { public: true, input: loginSchema, output: login }) },
        ...(process.env.ENABLE_EVAL_ENDPOINTS === "true" && {
            "/api/eval/actors": { post: endpoint("Create evaluation actors", { public: true, input: createActorsSchema, output: actors, created: true }) }
        }),
        "/api/orders": { post: endpoint("Customer creates an order", {
            input: createOrderSchema, output: order, created: true, replay: true,
            header: header("Idempotency-Key", "Unique per customer and order, 1 to 128 characters")
        }) },
        "/api/orders/{id}": { get: endpoint("Read an authorized order", { ids: id, output: order }) },
        "/api/orders/{id}/status": { post: endpoint("Advance or cancel an order", { ids: id, input: updateOrderStatusSchema, output: order }) },
        "/api/orders/{id}/track": { get: endpoint("Customer or admin opens a tracking stream", { ids: id, stream: true }) },
        "/api/riders/{id}/location": { post: endpoint("Rider updates position", { ids: id, input: updateLocationSchema }) },
        "/api/riders/{id}/offers": { get: endpoint("List this rider's live offers", { ids: id, output: z.object({
            offers: z.array(z.object({ offer_id: uuid, order_id: uuid }))
        }) }) },
        "/api/riders/{id}/offers/{offerId}/accept": { post: endpoint("Rider claims an offer", { ids: ["id", "offerId"] }) },
        "/api/payments/webhook": { post: endpoint("Record a signed payment event", {
            public: true, input: paymentWebhookSchema,
            header: header("X-Signature", "t=<Unix seconds>,v1=<hex HMAC-SHA256 of timestamp.rawBody>"),
            output: z.object({ received: z.boolean(), duplicate: z.boolean(), eventId: z.string() })
        }) },
        "/api/support/ask": { post: endpoint("Customer or admin asks about an order", {
            input: z.object({ orderId: uuid, question: z.string().min(1).max(500) }),
            output: z.object({ orderId: uuid, status: z.string(), answer: z.string(), delayReason: z.string(), etaMinutes: z.number().nullable() }).loose()
        }) }
    }
};
