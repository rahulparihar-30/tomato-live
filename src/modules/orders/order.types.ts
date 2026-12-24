export type OrderWithOwnership = {
    customerId: string;
    restaurant: {
        userId: string;
    };
    rider: {
        userId: string;
    } | null;
};