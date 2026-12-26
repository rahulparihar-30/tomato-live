import { afterEach, expect, it, vi } from "vitest";
import { answerQuestion } from "../../src/modules/support/support.service.js";

vi.mock("../../src/modules/tracking/tracking.service.js", () => ({
    trackingService: { getTrackingSnapshot: async () => ({
        status: "READY", riderId: null, riderLocation: null, etaMinutes: null
    }) }
}));

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const actor = { userId: "customer", role: "CUSTOMER" } as const;

it("uses Gemini function calling and ignores supplied order IDs and generated facts", async () => {
    vi.stubEnv("GEMINI_API_KEY", "mock");
    vi.stubEnv("GEMINI_MODEL", "custom-model");
    const provider = vi.fn(async (_url: string, _init: RequestInit) => Response.json({
        candidates: [{ content: { parts: [
            { text: "Delivered" },
            { functionCall: { name: "explainDelay", args: { orderId: "other" } } }
        ] } }]
    }));
    vi.stubGlobal("fetch", provider);
    const answer = await answerQuestion(actor, "owned", "What happened?");
    expect(provider).toHaveBeenCalledOnce();
    const [url, init] = provider.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/custom-model:generateContent");
    expect(init.headers).toMatchObject({ "x-goog-api-key": "mock" });
    const body = JSON.parse(String(init.body));
    expect(body.contents).toEqual([{ role: "user", parts: [{ text: "What happened?" }] }]);
    expect(body.toolConfig.functionCallingConfig.mode).toBe("ANY");
    expect(body.tools[0].functionDeclarations.map((f: { name: string }) => f.name))
        .toEqual(["getOrderStatus", "getDeliveryETA", "explainDelay"]);
    expect(answer).toMatchObject({ orderId: "owned", status: "READY", tool: "explainDelay", delayReason: "AWAITING_RIDER" });
    expect(answer.answer).not.toMatch(/delivered/i);
});

it.each([
    new Response(null, { status: 429 }),
    Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "cancelOrder" } }] } }] }),
    Response.json({ candidates: [] })
])("falls back to a local tool on an unusable Gemini response", async response => {
    vi.stubEnv("GEMINI_API_KEY", "mock");
    vi.stubGlobal("fetch", async () => response);
    expect((await answerQuestion(actor, "owned", "When will it arrive?")).tool).toBe("getDeliveryETA");
});

it("makes no external call without a Gemini key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const provider = vi.fn();
    vi.stubGlobal("fetch", provider);
    expect((await answerQuestion(actor, "owned", "Why is it late?")).tool).toBe("explainDelay");
    expect(provider).not.toHaveBeenCalled();
});
