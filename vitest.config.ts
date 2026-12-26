import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        include: [
            "tests/order-ready.test.mjs",
            "tests/integration/**/*.test.ts",
            "tests/auth/**/*.test.ts",
            "tests/unit/**/*.test.ts"
        ],
        testTimeout: 120000,
        hookTimeout: 30000,
        fileParallelism: false
    }
})