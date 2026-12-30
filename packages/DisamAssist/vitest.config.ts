import { defineConfig } from "vitest/config";

const config = defineConfig({
    cacheDir: "../../.cache/vite/DisamAssist",
    test: {
        environment: "jsdom",
        environmentOptions: { jsdom: { url: "https://zh.moegirl.org.cn/Test" } },
        include: ["tests/**/*.test.{ts,tsx}"],
        unstubGlobals: true,
        coverage: {
            provider: "istanbul",
            include: ["src/**/*.ts"],
            exclude: [
                "src/**/*.d.ts",
                "src/index.ts",
                "src/app.ts",
                "src/runtime.ts",
            ],
            reportsDirectory: "../../.cache/coverage/DisamAssist",
        },
    },
});

export default config;
