import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPageContent } from "#packages/UserMessages/src/api.ts";

vi.mock("#packages/UserMessages/src/api.ts", () => ({
    fetchPageContent: vi.fn(),
}));

const fetchConfigPage = vi.mocked(fetchPageContent);
const templates = [{ title: "提醒", template: "提醒", summary: "" }];
const validConfig = JSON.stringify({ templates });

beforeEach(() => {
    vi.resetModules();
    fetchConfigPage.mockReset();
    vi.stubGlobal("window", {});
    vi.stubGlobal("wgULS", (simplified: string) => simplified);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("prefetchConfig", () => {
    it("预取失败后，重新打开时重试，并共用重试请求与成功结果", async () => {
        fetchConfigPage.mockRejectedValueOnce(new Error("network error")).mockResolvedValueOnce(validConfig);

        const { prefetchConfig } = await import("#packages/UserMessages/src/config.ts");
        const failed = prefetchConfig();
        expect(prefetchConfig()).toBe(failed);
        await expect(failed).resolves.toMatchObject({ ok: false });
        expect(fetchConfigPage).toHaveBeenCalledTimes(1);

        const retry = prefetchConfig();
        expect(prefetchConfig()).toBe(retry);
        await expect(retry).resolves.toEqual({ ok: true, config: { templates } });
        expect(prefetchConfig()).toBe(retry);
        expect(fetchConfigPage).toHaveBeenCalledTimes(2);
    });

    it("配置解析失败后可以重新加载", async () => {
        fetchConfigPage.mockResolvedValueOnce("invalid JSON").mockResolvedValueOnce(validConfig);

        const { prefetchConfig } = await import("#packages/UserMessages/src/config.ts");
        await expect(prefetchConfig()).resolves.toMatchObject({ ok: false });
        await expect(prefetchConfig()).resolves.toEqual({ ok: true, config: { templates } });
        expect(fetchConfigPage).toHaveBeenCalledTimes(2);
    });

    it("预置加载失败时仅用自定义模板，重试成功后合并并缓存两者", async () => {
        const custom = { title: "自定义", template: "自定义", summary: "" };
        vi.stubGlobal("window", { UserMessages: { templates: [custom] } });
        fetchConfigPage.mockRejectedValueOnce(new Error("network error")).mockResolvedValueOnce(validConfig);

        const { prefetchConfig } = await import("#packages/UserMessages/src/config.ts");
        const result = prefetchConfig();
        await expect(result).resolves.toEqual({ ok: true, config: { templates: [custom] } });

        const retry = prefetchConfig();
        expect(prefetchConfig()).toBe(retry);
        await expect(retry).resolves.toEqual({ ok: true, config: { templates: [...templates, custom] } });
        expect(prefetchConfig()).toBe(retry);
        expect(fetchConfigPage).toHaveBeenCalledTimes(2);
    });
});
