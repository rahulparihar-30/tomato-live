export interface DispatchOrderJob {
    orderId: string
}

export interface ExpireOfferJob {
    orderId: string;
    offerId: string;
}

export type DispatchJobData = | DispatchOrderJob | ExpireOfferJob