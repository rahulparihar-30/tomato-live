import type {
    OrderStatus
} from "../../generated/prisma/enums.js";
import type {
    Coordinates
} from "../../utils/geo.js";

export interface RiderLocationEvent {
    type: "RIDER_LOCATION_UPDATED";
    riderId: string;
    lat: number;
    lng: number;
    timestamp: string;
}

export interface OrderStatusEvent {
    type: "ORDER_STATUS_UPDATED";
    orderId: string;
    status: OrderStatus;
    riderId: string | null;
    timestamp: string;
}

export interface OrderAssignedEvent {
    type: "ORDER_ASSIGNED";
    orderId: string;
    riderId: string;
    timestamp: string;
}

export type TrackingEvent =
    | RiderLocationEvent
    | OrderStatusEvent
    | OrderAssignedEvent;

export type TrackingListener = (
    event: TrackingEvent
) => void | Promise<void>;

export interface TrackingSnapshot {
    orderId: string;
    status: OrderStatus;

    riderId: string | null;
    riderLocation: Coordinates | null;
    riderOnline: boolean;

    restaurantLocation: Coordinates;
    deliveryLocation: Coordinates;

    distanceKm: number | null;
    etaMinutes: number | null;

    timestamp: string;
}