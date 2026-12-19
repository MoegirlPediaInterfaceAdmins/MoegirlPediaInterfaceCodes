import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { injectPlayerStyles, loadIframePlayer } from "./iframePlayerHelper.js";

const [bilibiliSource, acfunSource, qqSource, youkuSource] = await Promise.all([
    "BilibiliVideo",
    "AcfunVideo",
    "QQVideo",
    "YoukuVideo",
].map((name) => readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8")));

let window;
afterEach(() => window?.close());

it("waits for jQuery before initializing QQVideo and loads its player on intersection", async () => {
    ({ window } = new JSDOM('<div class="qqVideo" data-id="b0090n5DRSG"></div>', { runScripts: "outside-only" }));
    const target = window.document.querySelector(".qqVideo");
    let notify;
    const observe = vi.fn();
    const unobserve = vi.fn();
    window.IntersectionObserver = class {
        constructor(listener) {
            notify = listener;
        }

        observe = observe;
        unobserve = unobserve;
    };

    expect(window.$).toBeUndefined();
    window.eval(qqSource);
    const [[dependency, initialize]] = window.RLQ;
    expect(dependency).toBe("jquery");
    expect(observe).not.toHaveBeenCalled();

    window.$ = jQueryFactory(window);
    initialize();
    await vi.waitFor(() => expect(observe).toHaveBeenCalledWith(target));
    expect(target.querySelector("iframe")).toBeNull();
    notify([{ target, isIntersecting: false }]);
    expect(target.querySelector("iframe")).toBeNull();
    notify([{ target, isIntersecting: true }]);
    expect(target.querySelector("iframe")?.src).toBe("https://v.qq.com/txp/iframe/player.html?vid=b0090n5DRSG");
    expect(unobserve).toHaveBeenCalledWith(target);
});

it("preserves Youku IDs with optional trailing padding and rejects malformed IDs", async () => {
    const ids = ["XNTIwNTI0NTc2", "XMzg0MTE2NjAxNg=", "XMzg0MTE2NjAxNg==", "X=M", "X===", "X/other"];
    ({ window } = new JSDOM(ids.map((id) => `
        <div class="youku-video-container" data-id="${id}">
            <div class="youku-title"><span class="youku-toggle"></span></div>
            <div class="youku-iframe-container"></div>
        </div>
    `).join(""), { runScripts: "outside-only" }));
    window.$ = jQueryFactory(window);
    const { latestObserver } = loadIframePlayer(window);
    let run;
    window.mw = { hook: () => ({ add: (handler) => {
        run = handler;
    } }) };
    window.eval(youkuSource);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    initialize();
    run();
    await vi.waitFor(() => expect(latestObserver().observe).toHaveBeenCalledTimes(3));
    const iframes = [...window.document.querySelectorAll(".youku-iframe")];
    expect(iframes.map((iframe) => iframe.getAttribute("src"))).toEqual([null, null, null]);
    latestObserver().triggerAll(true);

    expect(iframes.map((iframe) => iframe.src))
        .toEqual(ids.slice(0, 3).map((id) => `https://player.youku.com/embed/${id}`));
    expect([...window.document.querySelectorAll(".youku-title a")].map((link) => link.href))
        .toEqual(ids.slice(0, 3).map((id) => `https://v.youku.com/v_show/id_${id}.html`));
    expect([...window.document.querySelectorAll("i")].map((error) => error.textContent))
        .toEqual(["id错误", "id错误", "id错误"]);
});

it.each([
    { t: undefined, opens: true, expectedPage: "1", expectedCid: "111" },
    { t: "0", opens: true, expectedPage: "1", expectedCid: "111" },
    { t: "30", opens: false, expectedPage: "2", expectedCid: "222" },
])("respects Bilibili autoExpand for data-auto-expand=true with t=$t (opens=$opens) and keeps autoplay=0", async ({ t, opens, expectedPage, expectedCid }) => {
    ({ window } = new JSDOM(`
        <div class="bilibili-video-container"
            data-id="BV1CtC8zmEPg"
            data-page="${expectedPage}"
            data-auto-expand="true"
            ${t === undefined ? "" : `data-t="${t}"`}>
            <div class="bilibili-title"><span class="bilibili-toggle">显示视频</span></div>
            <div class="bilibili-iframe-container" style="display:none"></div>
        </div>
    `, { runScripts: "outside-only", url: "https://zh.moegirl.org.cn/" }));
    const $ = window.$ = jQueryFactory(window);
    $.fx.off = true;
    $.ajax = ({ success }) => success({
        code: 0,
        data: {
            title: "示例视频",
            pages: [
                { cid: 111, page: 1, part: "第一P" },
                { cid: 222, page: 2, part: "目标分P" },
            ],
        },
    });
    window.mw = {
        config: { get: (key) => key === "wgCategories" ? [] : 0 },
        hook: () => ({ add: () => undefined }),
    };
    const { latestObserver } = loadIframePlayer(window);
    window.eval(bilibiliSource);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    await initialize();

    const root = window.document.querySelector(".bilibili-video-container");
    await vi.waitFor(() => expect(root.querySelector("iframe")).not.toBeNull());
    const iframe = root.querySelector("iframe");
    await vi.waitFor(() => expect(latestObserver().observe).toHaveBeenCalledWith(iframe));

    expect(root.classList.contains("onshow")).toBe(opens);
    if (!opens) {
        root.querySelector(".bilibili-toggle").click();
        expect(root.classList.contains("onshow")).toBe(true);
    }

    latestObserver().trigger(iframe, true);
    const params = new URL(iframe.src).searchParams;
    expect(params.get("autoplay")).toBe("0");
    expect(params.get("p")).toBe(expectedPage);
    expect(params.get("cid")).toBe(expectedCid);
    expect(params.get("t")).toBe(t === "30" ? "30" : null);
});

it.each([
    {
        name: "BilibiliVideo",
        source: bilibiliSource,
        html: `
            <div class="bilibili-video-container" data-id="av1">
                <div class="bilibili-title"><span class="bilibili-toggle">显示视频</span></div>
                <div class="bilibili-iframe-container" style="display:none"></div>
            </div>
        `,
        setupAjax: ($) => {
            $.ajax = ({ success }) => success({ code: 0, data: { title: "示例", pages: [{ cid: 999, page: 1, part: "P1" }] } });
        },
        expectedHost: "player.bilibili.com",
        expectedParam: ["cid", "999"],
    },
    {
        name: "AcfunVideo",
        source: acfunSource,
        html: `
            <div class="acfun-video-container" data-id="ac77591">
                <div class="acfun-title"><span class="acfun-toggle">显示视频</span></div>
                <div class="acfun-iframe-container" style="display:none"></div>
            </div>
        `,
        expectedHost: "www.acfun.cn",
    },
    {
        name: "YoukuVideo",
        source: youkuSource,
        html: `
            <div class="youku-video-container" data-id="XNTIwNTI0NTc2">
                <div class="youku-title"><span class="youku-toggle">显示视频</span></div>
                <div class="youku-iframe-container" style="display:none"></div>
            </div>
        `,
        expectedHost: "player.youku.com",
    },
])("falls back to direct loading without IntersectionObserver for $name", async ({ source, html, setupAjax, expectedHost, expectedParam }) => {
    ({ window } = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, {
        runScripts: "outside-only",
        url: "https://zh.moegirl.org.cn/",
    }));
    const $ = window.$ = jQueryFactory(window);
    $.fx.off = true;
    setupAjax?.($);
    window.mw = {
        config: { get: (key) => key === "wgCategories" ? [] : 0 },
        hook: () => ({ add: (run) => run() }),
    };
    injectPlayerStyles(window);
    const { observers } = loadIframePlayer(window, { withIntersectionObserver: false });
    window.eval(source);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    await initialize();

    await vi.waitFor(() => {
        const iframe = window.document.querySelector("iframe");
        expect(iframe?.getAttribute("src")).toBeTruthy();
    });
    expect(observers).toHaveLength(0);
    const iframe = window.document.querySelector("iframe");
    const url = new URL(iframe.src);
    expect(url.hostname).toBe(expectedHost);
    if (expectedParam) {
        expect(url.searchParams.get(expectedParam[0])).toBe(expectedParam[1]);
    }
    const overlay = window.document.querySelector(".iframe-player-loading");
    expect(window.getComputedStyle(overlay).display).not.toBe("none");
    iframe.dispatchEvent(new window.Event("load"));
    expect(window.getComputedStyle(overlay).display).toBe("none");
});
