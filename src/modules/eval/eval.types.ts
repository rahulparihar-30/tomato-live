

export interface EvalActor {
    id: string;
    token: string;
}

export interface EvalRider extends EvalActor {
    capacity: number;
}

export interface CreateAcorsResponse {
    riders: EvalRider[];
    restaurants: EvalActor[];
    customers: EvalActor[];
}