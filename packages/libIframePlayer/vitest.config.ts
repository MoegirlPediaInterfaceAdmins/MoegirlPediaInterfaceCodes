import { defineConfig } from "vitest/config";

export default defineConfig({
    // 默认缓存写进包内 node_modules/.vite；挪到 .cache/，包目录保持干净
    cacheDir: "../../.cache/vite/libIframePlayer",
    test: {
        environment: "jsdom",
        environmentOptions: { jsdom: { url: "https://zh.moegirl.org.cn/" } },
        include: ["tests/**/*.test.{ts,tsx}"],
        setupFiles: ["tests/helpers/setup.ts"],
        unstubGlobals: true,
        coverage: {
            provider: "istanbul",
            include: ["src/**/*.ts"],
            exclude: [
                "src/**/*.d.ts",
                "src/types.ts",
                "src/index.ts",
            ],
            reportsDirectory: "../../.cache/coverage/libIframePlayer",
            thresholds: {
                lines: 95,
                functions: 95,
                branches: 90,
                statements: 95,
            },
        },
    },
});
