
import { randomUUID } from "node:crypto";

type CloseConnection = () => void | Promise<void>;

export class TrackingConnectionsService {

    private connections = new Map<
        string,
        CloseConnection
    >();

    private shuttingDown = false;

    register(close: CloseConnection): string | null {

        if (this.shuttingDown) {
            return null;
        }

        const connectionId = randomUUID();

        this.connections.set(
            connectionId,
            close
        );

        return connectionId;
    }

    unregister(connectionId: string): void {

        this.connections.delete(connectionId);
    }

    getActiveCount(): number {

        return this.connections.size;
    }

    isShuttingDown(): boolean {

        return this.shuttingDown;
    }

    async closeAll(): Promise<void> {

        this.shuttingDown = true;

        const connections = [
            ...this.connections.values()
        ];

        console.log(
            `[Tracking] Closing ${connections.length} SSE connections`
        );

        const results = await Promise.allSettled(

            connections.map(close =>
                Promise.resolve().then(() => close())
            )

        );

        for (const result of results) {

            if (result.status === "rejected") {

                console.error(
                    "[Tracking] Connection cleanup failed",
                    result.reason
                );
            }
        }

        this.connections.clear();

        console.log(
            "[Tracking] All SSE connections closed"
        );
    }
}

export const trackingConnectionsService =
    new TrackingConnectionsService();
