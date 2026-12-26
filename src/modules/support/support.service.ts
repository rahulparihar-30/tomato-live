import type { AuthPayload } from "../auth/auth.types.js";
import { trackingService } from "../tracking/tracking.service.js";
import type { TrackingSnapshot } from "../tracking/tracking.types.js";

const tools = {
    getOrderStatus: "Find the current order status and rider location.",
    getDeliveryETA: "Estimate the remaining delivery time.",
    explainDelay: "Identify the current wait or missing tracking data."
};

type Tool = keyof typeof tools;

async function selectTool(question: string): Promise<Tool> {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (key) {
        const model = encodeURIComponent(process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite");
        const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
        try {
            const response = await fetch(endpoint, {
                method: "POST",
                headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
                signal: AbortSignal.timeout(5000),
                body: JSON.stringify({
                    contents: [{ role: "user", parts: [{ text: question }] }],
                    tools: [{
                        functionDeclarations: Object.entries(tools).map(([name, description]) => ({ name, description }))
                    }],
                    toolConfig: { functionCallingConfig: { mode: "ANY" } }
                })
            });
            if (response.ok) {
                const result = await response.json();
                const parts = result.candidates?.[0]?.content?.parts;
                // Only use an allowlisted name. The authenticated request supplies the order.
                if (Array.isArray(parts)) {
                    for (const part of parts) {
                        const name = part?.functionCall?.name;
                        if (typeof name === "string" && Object.hasOwn(tools, name)) return name as Tool;
                    }
                }
            }
        } catch {
            // Local routing keeps support available on timeouts and malformed responses.
        }
    }
    if (/late|delay|why|taking|slow|stuck|wait/i.test(question)) return "explainDelay";
    if (/eta|when|how long|arriv/i.test(question)) return "getDeliveryETA";
    return "getOrderStatus";
}

function classify(s: TrackingSnapshot) {
    if (s.status === "DELIVERED") return ["NONE", "Your order was delivered."] as const;
    if (s.status === "CANCELLED") return ["NONE", "Your order was cancelled."] as const;
    if (s.status === "PLACED") return ["AWAITING_ACCEPTANCE", "The restaurant has not accepted the order yet."] as const;
    if (s.status === "ACCEPTED") return ["PREPARATION", "The restaurant has not marked the food ready yet."] as const;
    if (!s.riderId) return ["AWAITING_RIDER", "The food is ready and awaiting rider assignment."] as const;
    if (!s.riderOnline || !s.riderLocation) return ["LOCATION_UNAVAILABLE", "There is no recent rider location."] as const;
    if (s.status === "READY") return ["AWAITING_PICKUP", "A rider is assigned and pickup is pending."] as const;
    return ["IN_TRANSIT", "The rider has picked up your order."] as const;
}

export async function answerQuestion(actor: AuthPayload, orderId: string, question: string) {
    // The tracking tool checks ownership before reading the rider's location.
    const snapshot = await trackingService.getTrackingSnapshot(orderId, actor);
    const tool = await selectTool(question);
    const [delayReason, stage] = classify(snapshot);
    const { status, etaMinutes, riderLocation, timestamp } = snapshot;
    const eta = etaMinutes === null ? "No current ETA is available." : `Estimated arrival in ${etaMinutes} min.`;
    const responses = {
        getOrderStatus: () => stage + (riderLocation ? ` Last rider position: ${riderLocation.lat}, ${riderLocation.lng}.` : ""),
        getDeliveryETA: () => stage,
        explainDelay: () => stage + " The order data does not establish a further cause for delay."
    };
    const terminal = status === "DELIVERED" || status === "CANCELLED";
    return {
        orderId, status, etaMinutes, riderLocation, timestamp, delayReason, tool,
        answer: terminal ? stage : `${responses[tool]()} ${eta}`
    };
}
