export const TRACKING_CONFIG = {

    AVERAGE_SPEED_KMH: 20,

    ROAD_DISTANCE_FACTOR: 1.3,

    PICKUP_BUFFER_MINUTES: 2,

    HEARTBEAT_INTERVAL_MS: 15000,

    LOCATION_STALE_SECONDS: 60

} as const;

export const TRACKING_CHANNELS = {

    rider: (riderId: string) =>
        `tracking:rider:${riderId}`,

    order: (orderId: string) =>
        `tracking:order:${orderId}`

};