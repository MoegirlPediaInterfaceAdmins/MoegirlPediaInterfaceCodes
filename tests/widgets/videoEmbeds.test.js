import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { injectPlayerStyles, loadIframePlayer } from "./iframePlayerHelper.js";

const [bilibiliSource, acfunSource, qqSource, vimeoSource, youkuSource, youtubeSource] = await Promise.all([
    "BilibiliVideo",
    "AcfunVideo",
    "QQVideo",
    "Vimeo",
    "YoukuVideo",
    "YouTube",
].map((name) => readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8")));

let window;
afterEach(() => window?.close());

it("waits for jQuery and libIframePlayer before initializing QQVideo, preserves CSS dimensions, and handles wikipage.content without duplicates", async () => {
    ({ window } = new JSDOM('<div class="qqVideo" data-id="b0090n5DRSG" data-width="calc(100% - 20px)" data-height="360"></div>', { runScripts: "outside-only" }));
    const target = window.document.querySelector(".qqVideo");
    const add = vi.fn();

    window.CSS = { supports: (property, value) => property === "width" && value === "calc(100% - 20px)" };
    window.mw = { hook: vi.fn(() => ({ add })) };

    expect(window.$).toBeUndefined();
    window.eval(qqSource);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("jquery");
    expect(dependencies).toContain("ext.gadget.libIframePlayer");

    window.$ = jQueryFactory(window);
    injectPlayerStyles(window, await readFile(new URL("../../widgets/zh/QQVideo/style.css", import.meta.url), "utf8"));
    const { latestObserver } = loadIframePlayer(window);
    initialize();
    await vi.waitFor(() => expect(add).toHaveBeenCalledWith(expect.any(Function)));
    expect(window.mw.hook).toHaveBeenCalledWith("wikipage.content");

    // calc() 宽度由公共库的 stage 承载；根节点保持块级，calc(100% - 20px) 才会按父容器解析
    const iframe = target.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(window.getComputedStyle(target).display).toBe("block");
    expect(iframe.parentElement.style.width).toBe("calc(100% - 20px)");
    expect(iframe.style.width).toBe("100%");
    expect(iframe.style.height).toBe("360px");
    expect(iframe.getAttribute("src")).toBeNull();
    latestObserver().trigger(iframe, false);
    expect(iframe.getAttribute("src")).toBeNull();
    latestObserver().trigger(iframe, true);
    expect(iframe.src).toBe("https://v.qq.com/txp/iframe/player.html?vid=b0090n5DRSG");
    expect(latestObserver().unobserve).toHaveBeenCalledWith(iframe);

    // 验证 wikipage.content 钩子初始化后插入节点且重复触发不会重复创建 iframe
    const hookHandler = add.mock.calls[0][0];
    const late = window.document.createElement("div");
    late.className = "qqVideo";
    late.dataset.id = "lateVid";
    late.dataset.width = "invalid-size";
    window.document.body.append(late);
    hookHandler(window.$(window.document.body));
    hookHandler(window.$(window.document.body));
    expect(late.querySelectorAll("iframe")).toHaveLength(1);
    expect(late.querySelector("iframe").style.width).toBe("480px");
    expect(late.querySelector("iframe").style.height).toBe("400px");
    expect(target.querySelectorAll("iframe")).toHaveLength(1);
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
    $.ajax = () => Promise.resolve({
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

it("keeps the direct Bilibili player URL when the metadata jqXHR rejects", async () => {
    ({ window } = new JSDOM(`
        <div class="bilibili-video-container" data-id="av1" data-page="2" data-title="示例" data-auto-expand="true">
            <div class="bilibili-title"></div>
            <div class="bilibili-iframe-container"></div>
        </div>
    `, { runScripts: "outside-only", url: "https://zh.moegirl.org.cn/" }));
    const $ = window.$ = jQueryFactory(window);
    const request = $.Deferred();
    $.ajax = vi.fn(() => request.promise());
    window.wgULS = (hans) => hans;
    window.mw = {
        config: { get: (key) => key === "wgCategories" ? [] : 0 },
        hook: () => ({ add: (run) => run() }),
    };
    loadIframePlayer(window, { withIntersectionObserver: false });
    window.eval(bilibiliSource);
    await window.RLQ[0][1]();

    const root = window.document.querySelector(".bilibili-video-container");
    expect(root.querySelector(".bilibili-title a").textContent).toContain("视频信息加载中");
    request.reject(null, "timeout");
    await vi.waitFor(() => expect(root.querySelector(".bilibili-title a").textContent).toBe("示例 (P2)"));

    const iframe = root.querySelector("iframe");
    await vi.waitFor(() => expect(iframe.getAttribute("src")).toBeTruthy());
    const url = new URL(iframe.src);
    expect(url.hostname).toBe("player.bilibili.com");
    expect(url.searchParams.get("aid")).toBe("1");
    expect(url.searchParams.get("p")).toBe("2");
    expect(url.searchParams.has("cid")).toBe(false);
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
            $.ajax = () => Promise.resolve({ code: 0, data: { title: "示例", pages: [{ cid: 999, page: 1, part: "P1" }] } });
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

it("preserves YouTube integer dimensions including 0 and whitespace-padded integers, and falls back on invalid values", async () => {
    ({ window } = new JSDOM(`
        <div class="widget-youtube-embed" data-video-id="zeroId" data-width="0" data-height="0"></div>
        <div class="widget-youtube-embed" data-video-id="paddedId" data-width="%20640%20" data-height="%20360%20"></div>
        <div class="widget-youtube-embed" data-video-id="fallbackId" data-width="abc" data-height="-10"></div>
    `, { runScripts: "outside-only", url: "https://zh.moegirl.org.cn/" }));
    window.$ = jQueryFactory(window);
    let run;
    window.mw = { hook: () => ({ add: (handler) => {
        run = handler;
    } }) };
    const { latestObserver } = loadIframePlayer(window);
    window.eval(youtubeSource);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    initialize();
    run(window.$(window.document.body));
    await vi.waitFor(() => expect(latestObserver().observe).toHaveBeenCalledTimes(3));
    const iframes = [...window.document.querySelectorAll("iframe")];
    expect(iframes.map((iframe) => [iframe.style.width, iframe.style.height])).toEqual([
        ["0px", "0px"],
        ["640px", "360px"],
        ["625px", "350px"],
    ]);
});

it("loads Vimeo before oEmbed settles and applies aspect ratio without reloading, keeping 400x300 on invalid oEmbed", async () => {
    ({ window } = new JSDOM(`<!doctype html><html><head></head><body>
        <div class="widget-vimeo-embed" data-video-id="123456"></div>
        <div class="widget-vimeo-embed" data-video-id="789012"></div>
        <div class="widget-vimeo-embed" data-video-id="111" data-width="0" data-height="0"></div>
        <div class="widget-vimeo-embed" data-video-id="222" data-width=" 640 "></div>
        <div class="widget-vimeo-embed" data-video-id="333" data-width="100%25"></div>
        <div class="widget-vimeo-embed" data-video-id="444" data-width=" 50%25 " data-height="240"></div>
    </body></html>`, { runScripts: "outside-only", url: "https://zh.moegirl.org.cn/" }));
    const $ = window.$ = jQueryFactory(window);
    $.fx.off = true;
    const resolvers = new Map();
    $.ajax = ({ data }) => new Promise((resolve) => {
        resolvers.set(data.url, resolve);
    });
    let run;
    window.mw = { hook: () => ({ add: (handler) => {
        run = handler;
    } }) };
    injectPlayerStyles(window, await readFile(new URL("../../widgets/zh/Vimeo/style.css", import.meta.url), "utf8"));
    const { latestObserver } = loadIframePlayer(window);
    window.eval(vimeoSource);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    initialize();
    run(window.$(window.document.body));

    const [first, second] = [...window.document.querySelectorAll(".widget-vimeo-embed")];
    await vi.waitFor(() => expect(latestObserver().observe).toHaveBeenCalledTimes(6));
    const firstIframe = first.querySelector("iframe");
    const secondIframe = second.querySelector("iframe");

    // 在 oEmbed Promise 尚未返回前，进入视口即可立即加载 iframe
    latestObserver().trigger(firstIframe, true);
    latestObserver().trigger(secondIframe, true);
    const initialFirstSrc = "https://player.vimeo.com/video/123456?title=0&byline=0&portrait=0&transparent=0";
    expect(firstIframe.src).toBe(initialFirstSrc);
    // 尺寸只经 HTML 属性给出（与迁移前一致），不写内联 CSS
    expect(firstIframe.getAttribute("width")).toBe("400");
    expect(firstIframe.getAttribute("height")).toBe("300");
    expect(firstIframe.style.width).toBe("");
    expect(firstIframe.style.height).toBe("");

    // resolve 合法尺寸：只更新比例与类名，不替换 iframe 实例也不改变 src
    resolvers.get("https://vimeo.com/123456")({ width: 640, height: 360 });
    resolvers.get("https://vimeo.com/789012")({ width: 0, height: -1 });
    await vi.waitFor(() => expect(firstIframe.classList.contains("vimeo-auto-ratio")).toBe(true));

    expect(first.querySelector("iframe")).toBe(firstIframe);
    expect(firstIframe.src).toBe(initialFirstSrc);
    expect(firstIframe.style.aspectRatio).toBe("640 / 360");
    expect(firstIframe.style.height).toBe("");

    // 失败/非法尺寸保持 400x300 兜底且不添加自动比例类
    expect(second.querySelector("iframe")).toBe(secondIframe);
    expect(secondIframe.getAttribute("width")).toBe("400");
    expect(secondIframe.getAttribute("height")).toBe("300");
    expect(secondIframe.style.width).toBe("");
    expect(secondIframe.style.height).toBe("");
    expect(secondIframe.classList.contains("vimeo-auto-ratio")).toBe(false);

    // 显式 0 保持 0×0，不会被内联回退尺寸覆盖；只给宽度时高度仍取默认值
    const [zero, widthOnly] = [...window.document.querySelectorAll(".widget-vimeo-embed")].slice(2);
    expect([zero.querySelector("iframe").getAttribute("width"), zero.querySelector("iframe").getAttribute("height")]).toEqual(["0", "0"]);
    expect(zero.querySelector("iframe").style.width).toBe("");
    expect(zero.querySelector("iframe").style.height).toBe("");
    expect([widthOnly.querySelector("iframe").getAttribute("width"), widthOnly.querySelector("iframe").getAttribute("height")]).toEqual(["640", "300"]);

    // 模板以 urlencode 输出宽度：合法百分比交给流式 stage（宽度写在 stage 上，iframe 填满），不再按 fit-content 的 stage 塌缩；
    // 百分比宽度同时通过 HTML 属性保留。实际宽度需在浏览器中测量（jsdom 不做布局）。
    const [fullWidth, halfWidth] = [...window.document.querySelectorAll(".widget-vimeo-embed")].slice(4);
    for (const [node, percent] of [[fullWidth, "100%"], [halfWidth, "50%"]]) {
        const stage = node.querySelector(".iframe-player-stage");
        const frame = node.querySelector("iframe");
        expect(stage.style.width).toBe(percent);
        expect(stage.style.maxWidth).toBe("100%");
        expect(frame.style.width).toBe("100%");
        expect(frame.getAttribute("width")).toBe(percent);
        expect(frame.parentElement).toBe(stage);
        expect(frame.nextElementSibling.classList.contains("vimeo-loading-overlay")).toBe(true);
    }
    expect(halfWidth.querySelector("iframe").getAttribute("height")).toBe("240");
    expect(halfWidth.querySelector("iframe").style.height).toBe("");
    // 只给百分比宽度时不去查 oEmbed 比例
    expect(resolvers.has("https://vimeo.com/333")).toBe(false);

    // 根节点保持块级，百分比或 calc() 宽度按父容器解析
    expect(window.getComputedStyle(first).display).toBe("block");
});

it.each([
    {
        name: "QQVideo",
        source: qqSource,
        html: '<div class="qqVideo" data-id="b0090n5DRSG"></div>',
        expectedHost: "v.qq.com",
        needsMw: true,
    },
    {
        name: "YouTube",
        source: youtubeSource,
        html: '<div class="widget-youtube-embed" data-video-id="dQw4w9WgXcQ"></div>',
        expectedHost: "www.youtube.com",
        needsMw: true,
    },
    {
        name: "Vimeo",
        source: vimeoSource,
        html: '<div class="widget-vimeo-embed" data-video-id="123456" data-width="500" data-height="300"></div>',
        expectedHost: "player.vimeo.com",
        needsMw: true,
    },
])("falls back to direct loading without IntersectionObserver for $name", async ({ source, html, expectedHost, needsMw }) => {
    ({ window } = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, {
        runScripts: "outside-only",
        url: "https://zh.moegirl.org.cn/",
    }));
    const $ = window.$ = jQueryFactory(window);
    $.fx.off = true;
    $.ajax = () => Promise.resolve({});
    if (needsMw) {
        window.mw = { hook: () => ({ add: (run) => run(window.$(window.document.body)) }) };
    }
    injectPlayerStyles(window);
    const { observers } = loadIframePlayer(window, { withIntersectionObserver: false });
    window.eval(source);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    initialize();

    await vi.waitFor(() => {
        const iframe = window.document.querySelector("iframe");
        expect(iframe?.getAttribute("src")).toBeTruthy();
    });
    expect(observers).toHaveLength(0);
    const iframe = window.document.querySelector("iframe");
    expect(new URL(iframe.src).hostname).toBe(expectedHost);
    const overlay = window.document.querySelector(".iframe-player-loading");
    expect(window.getComputedStyle(overlay).display).not.toBe("none");
    iframe.dispatchEvent(new window.Event("load"));
    expect(window.getComputedStyle(overlay).display).toBe("none");
});
