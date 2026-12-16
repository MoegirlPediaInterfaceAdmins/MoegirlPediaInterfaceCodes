import { afterEach, describe, expect, it, vi } from "vitest";
import { pageSource, renderedRevisionId } from "#packages/JSONViewer/src/source.ts";

describe("renderedRevisionId", () => {
    it("使用 MediaWiki 渲染的当前版本或单独查看的旧版本", () => {
        expect(renderedRevisionId(999, null)).toBe(999);
        expect(renderedRevisionId(123, undefined)).toBe(123);
    });

    it("使用 MediaWiki 解析出的新版，而不是猜测 diff=prev/next/cur 或数字参数", () => {
        expect(renderedRevisionId(123, 123)).toBe(123);
    });

    it("没有有效版本号或差异页的新版与渲染版本不一致时不增强", () => {
        expect(renderedRevisionId(0, 123)).toBeUndefined();
        expect(renderedRevisionId(123, 456)).toBeUndefined();
        expect(renderedRevisionId(123, 0)).toBeUndefined();
        expect(renderedRevisionId(Number.NaN, undefined)).toBeUndefined();
    });
});

describe("pageSource", () => {
    const mockResponse = (response: unknown) => {
        const post = vi.fn().mockResolvedValue(response);
        vi.stubGlobal("mw", { Api: class { public post = post; } });
        return post;
    };

    afterEach(() => vi.unstubAllGlobals());

    it("只查询指定版本，读到该版本的内容才替换", async () => {
        const content = '{"historical":true}';
        const post = mockResponse({ query: { pages: [{ revisions: [{ revid: 123, slots: { main: { content } } }] }] } });

        await expect(pageSource(123)).resolves.toBe(content);
        expect(post).toHaveBeenCalledExactlyOnceWith({
            action: "query",
            prop: "revisions",
            formatversion: "2",
            revids: 123,
            rvprop: "ids|content",
            rvslots: "main",
        });
    });

    it("返回最新版本而非请求版本时拒绝使用其内容", async () => {
        mockResponse({ query: { pages: [{ revisions: [{ revid: 999, slots: { main: { content: "{}" } } }] }] } });
        await expect(pageSource(123)).resolves.toBeUndefined();
    });

    it("指定版本不可读时不回退到最新版本", async () => {
        const post = mockResponse({ query: { pages: [{ revisions: [{ revid: 123, texthidden: true }] }] } });
        await expect(pageSource(123)).resolves.toBeUndefined();
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("找不到指定版本时保留原内容", async () => {
        mockResponse({ query: { badrevids: { 123: { revid: 123 } } } });
        await expect(pageSource(123)).resolves.toBeUndefined();
    });
});
