
import {
    redisPublisher,
    redisSubscriber
} from "../../config/redis.pubsub.js";

import {
    TRACKING_CHANNELS
} from "./tracking.constants.js";

import type {
    TrackingEvent,
    TrackingListener,
    RiderLocationEvent,
    OrderStatusEvent,
    OrderAssignedEvent
} from "./tracking.types.js";


export class TrackingPubSubService {

    private listeners = new Map<
        string,
        Set<TrackingListener>
    >();

    // Serialize subscription changes to prevent races.
    private operations: Promise<void> = Promise.resolve();

    constructor() {

        redisSubscriber.on(
            "message",
            (channel, message) => {

                this.handleMessage(channel, message);
            }
        );
    }

    private serialize<T>(
        operation: () => Promise<T>
    ): Promise<T> {

        const result = this.operations.then(operation);

        this.operations = result.then(
            () => undefined,
            () => undefined
        );

        return result;
    }

    private handleMessage(
        channel: string,
        message: string
    ): void {

        const listeners = this.listeners.get(channel);

        if (!listeners?.size) return;

        try {

            const event = JSON.parse(
                message
            ) as TrackingEvent;

            for (const listener of [...listeners]) {

                void Promise.resolve()
                    .then(() => listener(event))
                    .catch(error => {
                        console.error(
                            "[Tracking Listener]",
                            error
                        );
                    });
            }

        } catch (error) {

            console.error(
                "[Tracking PubSub] Invalid message",
                error
            );
        }
    }

    async publishRiderLocation(
        event: RiderLocationEvent
    ): Promise<void> {

        await redisPublisher.publish(
            TRACKING_CHANNELS.rider(event.riderId),
            JSON.stringify(event)
        );
    }

    async publishOrderStatus(
        event: OrderStatusEvent
    ): Promise<void> {

        await redisPublisher.publish(
            TRACKING_CHANNELS.order(event.orderId),
            JSON.stringify(event)
        );
    }

    async publishOrderAssignment(
        event: OrderAssignedEvent
    ): Promise<void> {

        await redisPublisher.publish(
            TRACKING_CHANNELS.order(event.orderId),
            JSON.stringify(event)
        );
    }

    async subscribe(
        channel: string,
        listener: TrackingListener
    ): Promise<() => Promise<void>> {

        await this.serialize(async () => {

            const existing = this.listeners.get(channel);

            if (existing) {

                existing.add(listener);

                return;
            }

            this.listeners.set(
                channel,
                new Set([listener])
            );

            try {

                await redisSubscriber.subscribe(channel);

            } catch (error) {

                this.listeners.delete(channel);

                throw error;
            }
        });

        return async () => {

            await this.unsubscribe(channel, listener);
        };
    }

    async unsubscribe(
        channel: string,
        listener: TrackingListener
    ): Promise<void> {

        await this.serialize(async () => {

            const listeners = this.listeners.get(channel);

            if (!listeners) return;

            listeners.delete(listener);

            if (listeners.size > 0) return;

            this.listeners.delete(channel);

            try {

                await redisSubscriber.unsubscribe(channel);

            } catch (error) {

                console.error(
                    "[Tracking] Redis unsubscribe failed",
                    error
                );
            }
        });
    }

    async subscribeToRider(
        riderId: string,
        listener: TrackingListener
    ) {

        return this.subscribe(
            TRACKING_CHANNELS.rider(riderId),
            listener
        );
    }

    async subscribeToOrder(
        orderId: string,
        listener: TrackingListener
    ) {

        return this.subscribe(
            TRACKING_CHANNELS.order(orderId),
            listener
        );
    }
}

export const trackingPubSubService =
    new TrackingPubSubService();
