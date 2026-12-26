import prisma from "../../database/prisma.js";
import { AppError } from "../../utils/app-error.js";
import type { PaymentWebhookInput } from "./payment.validation.js";
import type { PaymentReceipt } from "./payment.types.js";

export class PaymentService {
    async processWebhook(event: PaymentWebhookInput): Promise<PaymentReceipt> {
        const { order_id: orderId, amount } = event.data;
        return prisma.$transaction(async tx => {
            // ON CONFLICT waits for a concurrent first delivery to commit or roll back.
            const inserted = await tx.webhookEvent.createMany({
                data: [{ providerEventId: event.id, type: event.type, payload: event }],
                skipDuplicates: true
            });
            if (!inserted.count) {
                const prior = await tx.webhookEvent.findUniqueOrThrow({
                    where: { providerEventId: event.id }
                });
                const original = prior.payload as PaymentWebhookInput;
                if (prior.type !== event.type || original.data.order_id !== orderId ||
                    original.data.amount !== amount) {
                    throw new AppError(409, "EVENT_CONFLICT", "Event ID already used for another payload.");
                }
                return { received: true, duplicate: true, eventId: event.id };
            }

            // Use the same lock order as acceptance and cancellation.
            await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
            const order = await tx.order.findUnique({ where: { id: orderId }, include: { payment: true } });
            if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Order does not exist.");
            const payment = order.payment;
            if (!payment) throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment does not exist.");
            if (!payment.amount.equals(amount) || !order.total.equals(amount)) {
                throw new AppError(409, "PAYMENT_AMOUNT_MISMATCH", "Amount must match the order total.");
            }

            const where = { orderId };
            if (event.type === "payment.succeeded" && ["FAILED", "PENDING"].includes(payment.status)) {
                await tx.payment.update({ where, data: { status: "SUCCEEDED", paidAt: new Date() } });
                if (order.status === "CANCELLED") {
                    await tx.outboxEvent.create({ data: {
                        eventType: "REFUND_REQUESTED", aggregateId: orderId,
                        payload: { orderId, paymentId: payment.id }
                    } });
                }
            } else if (event.type === "payment.failed" && payment.status === "PENDING") {
                await tx.payment.update({ where, data: { status: "FAILED" } });
            } else if (event.type === "payment.refunded" && payment.status !== "REFUNDED") {
                if (payment.status !== "SUCCEEDED") {
                    throw new AppError(409, "INVALID_REFUND", "Only successful payments can be refunded.");
                }
                await tx.payment.update({ where, data: { status: "REFUNDED" } });
                await tx.outboxEvent.updateMany({
                    where: { aggregateId: orderId, eventType: "REFUND_REQUESTED", status: "PENDING" },
                    data: { status: "PROCESSED", processedAt: new Date() }
                });
            }
            return { received: true, duplicate: false, eventId: event.id };
        });
    }
}
export const paymentService = new PaymentService();
