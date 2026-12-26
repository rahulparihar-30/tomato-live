import { Request, Response, NextFunction } from "express";
import { RiderService } from "./rider.service.js";
import { AppError } from "../../utils/app-error.js";
import { riderIdSchema, updateLocationSchema } from "./rider.validation.js";
import { offerIdSchema } from "./rider.validation.js";


const riderService = new RiderService()


export class RiderController {
    async updateLocation(
        req: Request,
        res: Response,
        next: NextFunction
    ) {
        try {
            const actor = req.user;
            if (!actor) {
                throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
            }

            const riderId = riderIdSchema.parse(req.params.id);
            const payload = updateLocationSchema.parse(req.body)

            const result = await riderService.updateLocation(riderId, actor, payload)
            return res.status(200).json(result)
        } catch (err) {
            next(err)
        }
    }

    async getOffers(
        req: Request,
        res: Response,
        next: NextFunction
    ) {

        try {

            const actor = req.user;

            if (!actor) {
                throw new AppError(
                    401,
                    "UNAUTHORIZED",
                    "Authentication required."
                );
            }

            const riderId = riderIdSchema.parse(
                req.params.id
            );

            const offers = await riderService.getOffers(
                riderId,
                actor
            );

            return res.status(200).json(offers);

        } catch (error) {
            next(error);
        }
    }


async acceptOffer(
    req: Request,
    res: Response,
    next: NextFunction
) {

    try {

        const actor = req.user;

        if (!actor) {
            throw new AppError(
                401,
                "UNAUTHORIZED",
                "Authentication required."
            );
        }

        const riderId = riderIdSchema.parse(
            req.params.id
        );

        const offerId = offerIdSchema.parse(
            req.params.offerId
        );

        const result = await riderService.acceptOffer(
            riderId,
            offerId,
            actor
        );

        return res.status(200).json(result);

    } catch (error) {
        next(error);
    }
}

}