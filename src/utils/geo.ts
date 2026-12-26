export function generateNearbyLocation(
    lat: number,
    lng: number,
    radiusKm: number = 1
) {
    const earthRadius = 6371;
    const distance =
        (radiusKm * Math.sqrt(Math.random())) / earthRadius;

    const bearing = Math.random() * 2 * Math.PI;

    const lat1 = lat * Math.PI / 180;
    const lng1 = lng * Math.PI / 180;

    const lat2 = Math.asin(
        Math.sin(lat1) * Math.cos(distance) +
        Math.cos(lat1) * Math.sin(distance) *
        Math.cos(bearing)
    );

    const lng2 = lng1 + Math.atan2(
        Math.sin(bearing) * Math.sin(distance) *
        Math.cos(lat1),
        Math.cos(distance) -
        Math.sin(lat1) * Math.sin(lat2)
    );

    return {
        lat: lat2 * 180 / Math.PI,
        lng: ((lng2 * 180 / Math.PI + 540) % 360) - 180
    };
}


export interface Coordinates {
    lat: number;
    lng: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
}

export function calculateDistance(
    from: Coordinates,
    to: Coordinates
): number {

    const lat1 = toRadians(from.lat);
    const lat2 = toRadians(to.lat);

    const deltaLat = toRadians(to.lat - from.lat);
    const deltaLng = toRadians(to.lng - from.lng);

    const a =
        Math.sin(deltaLat / 2) ** 2 +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(deltaLng / 2) ** 2;

    const safeA = Math.min(1, Math.max(0, a));

    const c = 2 * Math.atan2(
        Math.sqrt(safeA),
        Math.sqrt(1 - safeA)
    );

    return EARTH_RADIUS_KM * c;
}
