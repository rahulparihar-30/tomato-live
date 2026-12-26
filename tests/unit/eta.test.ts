
import { describe, it, expect } from "vitest";

import {
    calculateDistance
} from "../../src/utils/geo.js";

import {
    etaService
} from "../../src/modules/tracking/eta.service.js";

describe("Distance and ETA calculation", () => {

    const restaurant = {
        lat: 12.9116,
        lng: 77.6389
    };

    const customer = {
        lat: 12.9180,
        lng: 77.6450
    };

    const rider = {
        lat: 12.9100,
        lng: 77.6370
    };

    it("returns zero distance for identical coordinates", () => {

        expect(
            calculateDistance(restaurant, restaurant)
        ).toBe(0);
    });

    it("calculates geographical distance correctly", () => {

        const distance = calculateDistance(
            { lat: 0, lng: 0 },
            { lat: 0, lng: 1 }
        );

        expect(distance).toBeCloseTo(111.19, 1);
    });

    it("calculates ETA for a READY order", () => {

        const result = etaService.calculateETA({
            status: "READY",
            riderLocation: rider,
            restaurantLocation: restaurant,
            deliveryLocation: customer
        });

        expect(result).not.toBeNull();
        expect(result!.etaMinutes).toBeGreaterThan(0);
    });

    it("calculates ETA for a picked-up order", () => {

        const result = etaService.calculateETA({
            status: "PICKED_UP",
            riderLocation: rider,
            restaurantLocation: restaurant,
            deliveryLocation: customer
        });

        expect(result).not.toBeNull();
        expect(result!.distanceKm).toBeGreaterThan(0);
    });

    it("returns zero ETA for delivered orders", () => {

        const result = etaService.calculateETA({
            status: "DELIVERED",
            riderLocation: null,
            restaurantLocation: restaurant,
            deliveryLocation: customer
        });

        expect(result).toEqual({
            distanceKm: 0,
            etaMinutes: 0
        });
    });

    it("returns null when rider location is unavailable", () => {

        const result = etaService.calculateETA({
            status: "READY",
            riderLocation: null,
            restaurantLocation: restaurant,
            deliveryLocation: customer
        });

        expect(result).toBeNull();
    });

});
