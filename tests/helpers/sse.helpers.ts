
import type {
    TrackingSnapshot
} from "../../src/modules/tracking/tracking.types.js";

const BASE_URL =
    process.env.TEST_API_URL ||
    "http://localhost:5000";

export interface SSEEvent {
    event: string;
    data: TrackingSnapshot;
}

export class SSEClient {

    private controller = new AbortController();

    private reader:
        ReadableStreamDefaultReader<Uint8Array> | undefined;

    private decoder = new TextDecoder();

    private buffer = "";

    private events: SSEEvent[] = [];

    private ended = false;

    private failure: unknown;

    private readingTask: Promise<void> | undefined;


    async connect(
        orderId: string,
        token: string
    ): Promise<void> {

        const timeout = setTimeout(() => {
            this.controller.abort();
        }, 10000);

        try {

            const response = await fetch(
                `${BASE_URL}/api/orders/${orderId}/track`,
                {
                    headers: {
                        Authorization: `Bearer ${token}`,
                        Accept: "text/event-stream"
                    },
                    signal: this.controller.signal
                }
            );

            if (!response.ok || !response.body) {

                this.controller.abort();

                throw new Error(
                    `SSE connection failed: ${response.status}`
                );
            }

            const contentType =
                response.headers.get("content-type");

            if (!contentType?.includes("text/event-stream")) {

                this.controller.abort();

                throw new Error("Invalid SSE content type");
            }

            this.reader = response.body.getReader();

            this.readingTask = this.readStream();

        } finally {

            clearTimeout(timeout);
        }
    }


    private async readStream(): Promise<void> {

        if (!this.reader) return;

        try {

            while (true) {

                const { done, value } =
                    await this.reader.read();

                if (done) {

                    this.ended = true;

                    break;
                }

                this.buffer += this.decoder.decode(
                    value,
                    { stream: true }
                );

                this.parseBuffer();
            }

        } catch (error) {

            if (!this.controller.signal.aborted) {

                this.failure = error;
            }

        } finally {

            this.ended = true;

            this.reader.releaseLock();
        }
    }


    private parseBuffer(): void {

        let boundary: number;

        while (
            (boundary = this.buffer.indexOf("\n\n")) !== -1
        ) {

            const block = this.buffer.slice(0, boundary);

            this.buffer =
                this.buffer.slice(boundary + 2);

            let eventName = "message";

            const dataLines: string[] = [];

            for (const line of block.split("\n")) {

                if (line.startsWith("event:")) {

                    eventName = line.slice(6).trim();

                } else if (line.startsWith("data:")) {

                    dataLines.push(line.slice(5).trim());
                }
            }

            // Ignore heartbeats and reconnect directives.
            if (dataLines.length === 0) continue;

            this.events.push({

                event: eventName,

                data: JSON.parse(dataLines.join("\n"))

            });
        }
    }


    async waitForEvent(
        predicate: (event: SSEEvent) => boolean,
        timeoutMs = 10000
    ): Promise<SSEEvent> {

        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline) {

            const index = this.events.findIndex(predicate);

            if (index !== -1) {

                return this.events.splice(index, 1)[0]!;
            }

            if (this.failure) {
                throw this.failure;
            }

            if (this.ended) {

                throw new Error(
                    "SSE stream ended before expected event"
                );
            }

            await new Promise<void>(resolve =>
                setTimeout(resolve, 50)
            );
        }

        throw new Error(
            "Timed out waiting for SSE event"
        );
    }


    async waitForClose(
        timeoutMs = 5000
    ): Promise<void> {

        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline) {

            if (this.failure) {
                throw this.failure;
            }

            if (this.ended) return;

            await new Promise<void>(resolve =>
                setTimeout(resolve, 50)
            );
        }

        throw new Error(
            "SSE connection did not close"
        );
    }


    async close(): Promise<void> {

        this.controller.abort();

        await this.readingTask;
    }
}
