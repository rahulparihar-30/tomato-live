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