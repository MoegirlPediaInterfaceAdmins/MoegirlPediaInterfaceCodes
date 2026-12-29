import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/DisamAssist/Gadget-DisamAssist.js", import.meta.url), "utf8");
const gadget = source.replace("    install();\n", "    expose({ loadPagesBatch, savePage });\n");
const timestamp = "2026-12-29T09:00:00Z";
let currentWindow;

afterEach(() => {
    currentWindow?.close();
});

const setup = (revisions) => {
    const { window } = new JSDOM();
    currentWindow = window;
    const jquery = jQueryFactory(window);
    // eslint-disable-next-line promise/prefer-await-to-callbacks -- jQuery ready 的替身：立即执行小工具初始化回调
    const $ = Object.assign((callback) => callback(), { Deferred: jquery.Deferred });
    const post = vi.fn(() => $.Deferred().resolve({
        curtimestamp: timestamp,
        query: { pages: [{ title: "A", revisions }] },
    }).promise());
    const postWithToken = vi.fn(() => $.Deferred().resolve().promise());
    let functions;
    runInNewContext(gadget, {
        $,
        expose: (value) => {
            functions = value;
        },
        mw: {
            config: { get: () => ({}) },
            Api: class {
                post = post;
                postWithToken = postWithToken;
            },
        },
        wgULS: (text) => text,
    });
    return { ...functions, post, postWithToken };
};

test("消歧义编辑使用实际读取的版本 ID 与查询时间", async () => {
    const { loadPagesBatch, savePage, post, postWithToken } = setup([{ content: "[[歧义词]]", revid: 42 }]);
    const { A: page } = await loadPagesBatch(["A"]);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ rvprop: "ids|content", curtimestamp: 1 }));
    page.content = "[[目标条目]]";
    await savePage("A", page, "摘要");
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
        title: "A",
        text: "[[目标条目]]",
        baserevid: 42,
        starttimestamp: timestamp,
    }));
    expect(postWithToken.mock.calls[0][1]).not.toHaveProperty("basetimestamp");
});

test("无法读取有效版本 ID 时不提交消歧义编辑", async () => {
    const { loadPagesBatch, savePage, postWithToken } = setup([{ content: "[[歧义词]]" }]);
    const { A: page } = await loadPagesBatch(["A"]);
    await expect(savePage("A", page, "摘要")).rejects.toBe("无法读取页面版本：A");
    expect(postWithToken).not.toHaveBeenCalled();
});
