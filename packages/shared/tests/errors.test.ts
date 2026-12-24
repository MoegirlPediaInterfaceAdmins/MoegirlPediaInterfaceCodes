import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
    vi.unstubAllGlobals();
});

it("区分不同调用方的错误文案，并兼容两种 API 错误信封", async () => {
    vi.stubGlobal("wgULS", (text: string) => text);
    const { createSendErrorFormatter, toErrorMessage } = await import("#packages/shared/src/mediawiki/errors.ts");
    const format = createSendErrorFormatter({ denied: "拒绝" }, "被濫用過濾器阻止");
    const other = createSendErrorFormatter({}, "被濫用過濾器阻止");
    expect(format("denied", { error: { info: "详情" } })).toBe("拒绝（详情）");
    expect(format("denied", { errors: [{ info: "详情" }] })).toBe("拒绝（详情）");
    expect(other("denied")).toBe("发送失败（denied）");
    expect(format("toString")).toBe("发送失败（toString）");
    expect(format("abusefilter-warning")).toBe("被滥用过滤器阻止（abusefilter-warning）");
    expect(toErrorMessage(new Error("失败"))).toBe("失败");
    expect(toErrorMessage(42)).toBe("42");
});
