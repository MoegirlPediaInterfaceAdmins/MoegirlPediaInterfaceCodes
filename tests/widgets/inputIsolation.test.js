import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

let window;
afterEach(() => window?.close());

const openWidget = async (name, html, config = {}) => {
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://wiki.example.org/" }));
    const $ = jQueryFactory(window);
    Object.assign(window, {
        $,
        wgULS: (text) => text,
        wgUVS: (text) => text,
        mw: {
            config: { get: (key) => config[key] },
            util: { getUrl: (title) => `/wiki/${encodeURIComponent(title)}`, addCSS: vi.fn() },
            loader: { using: vi.fn().mockResolvedValue(undefined) },
            notify: vi.fn(),
        },
    });
    window.eval(await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8"));
    return { $, run: window.RLQ[0][1], mw: window.mw };
};

it("keeps valid BilibiliCount rows when other IDs or values are absent", async () => {
    const { $, run } = await openWidget("BilibiliCount", `
        <span class="bilibiliCount"></span>
        <span class="bilibiliCount" data-bilibili-count-id="av123" data-decimal-length="101"></span>
        <span class="bilibiliCount" data-bilibili-count-id="av124"></span>
        <span class="bilibiliCount" data-bilibili-count-id="av125"></span>
        <span class="bilibiliCount" data-bilibili-count-id="BV1xx411c7mD" data-bilibili-count-type="title"></span>`);
    const videos = {
        aid: { 123: { status: "ok", data: { view: 12345 } }, 124: { status: "error" } },
        bvid: { "1xx411c7mD": { status: "ok", data: { title: "A & B < 10" } } },
    };
    window.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ query: { code: 0, videos } }) });
    await run();
    expect(window.fetch).toHaveBeenCalledTimes(2);
    const rows = $(".bilibiliCount");
    expect(rows.eq(0).text()).toContain("参数 id 错误");
    expect(rows.eq(1).text()).toBe("1.23万");
    expect(rows.eq(2).text()).toContain("无数据");
    expect(rows.eq(3).text()).toContain("无数据");
    expect(rows.eq(4).text()).toBe("A & B < 10");
});

it("does not replace a BatchMove destination or report failed lookups as vacant", async () => {
    const { mw, run } = await openWidget("BatchMove", '<div id="mw-content-text"></div>', { wgPageName: "MediaWiki:BatchMove", wgUserGroups: ["confirmed"] });
    const createMwApp = vi.fn(() => ({ component: vi.fn(), mount: vi.fn() }));
    const post = vi.fn().mockResolvedValueOnce({ query: { allmessages: [{ content: "* Test" }] } }).mockRejectedValueOnce(new Error("timeout"));
    const postWithToken = vi.fn((_token, { from, to }) => window.$.Deferred().resolve({ move: { from, to } }).promise());
    mw.Api = class {
        post = post;
        postWithToken = postWithToken;
    };
    mw.loader = {
        getState: (name) => name === "ext.gadget.site-lib" ? null : "ready",
        using: (_modules, ready) => ready((name) => name === "vue" ? { createMwApp } : {}),
    };
    await run();
    const { data, methods } = createMwApp.mock.calls[0][0];
    const app = { ...data(), ...methods, showAlert: vi.fn(), pagesText: "Alpha|Beta", replaceFind: "Alpha", replaceTo: "Gamma" };
    app.applyReplace();
    expect(app.pagesText).toBe("Alpha|Beta");
    expect(app.showAlert).toHaveBeenCalledOnce();
    await app.executePrecheck();
    expect(app.moveRows[0].precheck.checked).toBe(false);
    expect(mw.notify).toHaveBeenCalledWith(expect.stringContaining("预检请求失败"), { type: "warn" });
    expect(app.isPrechecking).toBe(false);
    app.pagesText = "Alpha";
    app.replaceTo = "$&";
    app.applyReplace();
    expect(app.moveRows[0].to).toBe("$&");
    expect(postWithToken).not.toHaveBeenCalled();

    app.pagesText = "Alpha|Beta\nGamma -> Delta";
    app.loadFromTextarea();
    app.showConfirm = vi.fn().mockResolvedValue(true);
    app.intervalInput = 0;
    await app.runBatchMoveTask(app.moveRows);
    expect(postWithToken.mock.calls.map(([token, { action, from, to }]) => [token, action, from, to])).toEqual([
        ["csrf", "move", "Alpha", "Beta"],
        ["csrf", "move", "Gamma", "Delta"],
    ]);
});

it("builds a gadget TOC without requiring a line break and preserves external links", async () => {
    const { $, run } = await openWidget("GadgetsToc", `
        <div id="mw-content-text"><div class="mw-heading"><h2>常用</h2></div>
        <ul><li id="gadget-A.B">工具甲</li><li id="gadget-B">工具乙<br>说明</li></ul>
        <a id="offsite" href="https://example.org/docs">文档</a></div>`);
    $.getScript = vi.fn().mockResolvedValue(undefined);
    window.location.hash = "#gadget-A.B";
    await run();
    expect($("#toc h3").text()).toBe("常用");
    expect($("#toc li").text()).toBe("工具甲工具乙");
    expect($(".highlight").text()).toBe("工具甲");
    expect($("#offsite").attr("href")).toBe("https://example.org/docs");
});
