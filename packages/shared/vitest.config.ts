import { defineConfig } from "vitest/config";

export default defineConfig({
    cacheDir: "../../.cache/vite/shared",
    test: {
        coverage: {
            provider: "istanbul",
            include: ["src/**/*.ts"],
            reportsDirectory: "../../.cache/coverage/shared",
        },
    },
});
