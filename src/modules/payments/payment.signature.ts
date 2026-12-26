
import {
    createHmac,
    timingSafeEqual
} from "node:crypto";

import { AppError } from "../../utils/app-error.js";

import {
    PAYMENT_CONFIG
} from "./payment.constants.js";


export function verifyPaymentSignature(

    rawBody: Buffer,

    signatureHeader: string | undefined

): void {

    const secret = process.env.PAYMENT_WEBHOOK_SECRET;

    if (!secret) {

        throw new AppError(
            500,
            "PAYMENT_SECRET_MISSING",
            "Payment webhook is not configured."
        );
    }

    if (!signatureHeader) {

        throw new AppError(
            401,
            "MISSING_SIGNATURE",
            "Webhook signature is required."
        );
    }


    // 1. Extract timestamp and signature.

    const parts = signatureHeader
        .split(",")
        .map(part => part.trim());

    const timestamps = parts
        .filter(part => part.startsWith("t="))
        .map(part => part.slice(2));

    const signatures = parts
        .filter(part => part.startsWith("v1="))
        .map(part => part.slice(3));

    if (
        timestamps.length !== 1 ||
        signatures.length !== 1
    ) {

        throw new AppError(
            401,
            "INVALID_SIGNATURE_FORMAT",
            "Invalid webhook signature format."
        );
    }

    const timestamp = timestamps[0]!;

    const signature = signatures[0]!;


    // 2. Validate timestamp and signature format.

    if (
        !/^\d+$/.test(timestamp) ||
        !/^[a-fA-F0-9]{64}$/.test(signature)
    ) {

        throw new AppError(
            401,
            "INVALID_SIGNATURE_FORMAT",
            "Invalid webhook signature format."
        );
    }

    const timestampSeconds = Number(timestamp);

    if (!Number.isSafeInteger(timestampSeconds)) {

        throw new AppError(
            401,
            "INVALID_TIMESTAMP",
            "Invalid webhook timestamp."
        );
    }


    // 3. Prevent replay attacks.

    const currentTimestamp =
        Math.floor(Date.now() / 1000);

    const tolerance =
        PAYMENT_CONFIG.SIGNATURE_TOLERANCE_SECONDS;

    if (
        !Number.isFinite(tolerance) ||
        tolerance <= 0
    ) {

        throw new AppError(
            500,
            "INVALID_PAYMENT_CONFIG",
            "Invalid payment webhook configuration."
        );
    }

    const difference = Math.abs(
        currentTimestamp - timestampSeconds
    );

    if (difference > tolerance) {

        throw new AppError(
            401,
            "WEBHOOK_TIMESTAMP_EXPIRED",
            "Webhook timestamp is outside the allowed window."
        );
    }


    // 4. Calculate expected HMAC.

    const expectedSignature = createHmac(
        "sha256",
        secret
    )
        .update(`${timestamp}.`)
        .update(rawBody)
        .digest();


    // 5. Convert provided signature to Buffer.

    const receivedSignature = Buffer.from(
        signature,
        "hex"
    );


    // 6. Constant-time comparison.

    if (
        expectedSignature.length !==
            receivedSignature.length ||

        !timingSafeEqual(
            expectedSignature,
            receivedSignature
        )
    ) {

        throw new AppError(
            401,
            "INVALID_SIGNATURE",
            "Webhook signature verification failed."
        );
    }
}
