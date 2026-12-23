import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { URL } from "node:url";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { injectPlayerStyles, loadIframePlayer } from "./iframePlayerHelper.js";

const readWidget = (name, file) => readFile(new URL(`../../widgets/zh/${name}/${file}`, import.meta.url), "utf8");

const libPlayerWidgets = new Set(["AcfunVideo", "BilibiliVideo", "YoukuVideo"]);

let window;
afterEach(() => window?.close());

const openWidget = async (name, markup, theme = "", selectVariant = (hans) => hans, ajax = () => Promise.resolve()) => {
    const [source, css] = await Promise.all([readWidget(name, "script.js"), readWidget(name, "style.css")]);
    const html = `<!doctype html><html class="${theme}"><head></head><body>${markup}</body></html>`;
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://example.org/" }));
    window.$ = jQueryFactory(window);
    window.wgULS = selectVariant;
    window.$.fx.off = true;
    window.$.ajax = ajax;
    const usesLibPlayer = libPlayerWidgets.has(name) || source.includes("ext.gadget.libIframePlayer");
    let getLatestObserver;
    if (usesLibPlayer) {
        injectPlayerStyles(window, css);
        ({ latestObserver: getLatestObserver } = loadIframePlayer(window));
    } else {
        const style = window.document.createElement("style");
        style.textContent = css;
        window.document.head.append(style);
    }
    const callbacks = [];
    window.mw = {
        config: {
            get: (key) => ({
                wgNamespaceNumber: 2,
                wgCategories: [],
            })[key] ?? 0,
        },
        hook: () => ({ add: (listener) => callbacks.push(listener) }),
    };
    window.eval(source);
    const [[dependencies, initialize]] = window.RLQ;
    if (source.includes("wgULS(")) {
        expect(dependencies).toContain("ext.gadget.site-lib");
    }
    if (usesLibPlayer) {
        expect(dependencies).toContain("ext.gadget.libIframePlayer");
    }
    await initialize();
    const { document } = window;
    for (const listener of callbacks) {
        listener(window.$(document.body));
    }
    if (usesLibPlayer) {
        await setImmediate();
        getLatestObserver?.().triggerAll(true);
    }
    return document;
};

it.each([
    ["AcfunVideo", "acfun", "77591"],
    ["BilibiliVideo", "bilibili", "BV1CtC8zmEPg"],
    ["YoukuVideo", "youku", "XNTIwNTI0NTc2"],
])("applies the skin's palette to %s without changing the loading lifecycle", async (name, prefix, id) => {
    const document = await openWidget(name, `
        <div class="${prefix}-video-container" data-id="${id}">
            <div class="${prefix}-title"><span class="${prefix}-toggle"></span></div>
            <div class="${prefix}-iframe-container"></div>
        </div>`);
    const overlay = document.querySelector(`.${prefix}-loading-overlay`);
    expect(overlay.textContent).toBe("正在加载中，若长时间空白则说明是网络问题……");
    const iframe = document.querySelector("iframe");
    expect(window.getComputedStyle(overlay).backgroundColor).toBe("rgb(255, 255, 255)");
    for (const [background, foreground] of [
        ["--theme-background-color", "--theme-text-color"],
        ["--background-color-base", "--color-base"],
    ]) {
        document.documentElement.style.setProperty(background, "#262626");
        document.documentElement.style.setProperty(foreground, "#e4e4e4");
        expect(window.getComputedStyle(overlay).backgroundColor).toBe("rgb(38, 38, 38)");
        expect(window.getComputedStyle(overlay).color).toBe("rgb(228, 228, 228)");
        document.documentElement.style.removeProperty(background);
        document.documentElement.style.removeProperty(foreground);
    }
    iframe.dispatchEvent(new window.Event("load"));
    expect(window.getComputedStyle(overlay).display).toBe("none");
});

it.each([
    ["AppleMusic", "appleMusic", 'data-id="123"', "dark"],
    ["Bandcamp", "bandcamp", 'data-id="123" data-layout="Slim"', "dark"],
    ["Music163", "music163", 'data-id="123"', "light"],
    ["Soundcloud", "soundcloud", 'data-id="123" data-layout="classic"', "dark"],
    ["Spotify", "spotify", 'data-id="spotify:track:4uLU6hMCjMI75M1A2tKUQC"', "dark"],
])("the local %s overlay is themed and the iframe uses the appropriate provider scheme", async (name, prefix, data, darkScheme) => {
    const document = await openWidget(name, `<div class="${prefix}" ${data}></div>`, "dark", (_hans, hant) => hant);
    document.documentElement.style.setProperty("--theme-background-color", "#262626");
    document.documentElement.style.setProperty("--theme-text-color", "#e4e4e4");
    const overlay = document.querySelector(".iframe-player-loading");
    const iframe = document.querySelector("iframe");
    expect(overlay.textContent).toBe("正在載入中，若長時間空白則表示網路有問題……");
    expect(window.getComputedStyle(overlay).backgroundColor).toBe("rgb(38, 38, 38)");
    expect(window.getComputedStyle(iframe).colorScheme).toBe(darkScheme);
    document.documentElement.className = "skin-theme-clientpref-night";
    expect(window.getComputedStyle(iframe).colorScheme).toBe(darkScheme);
    const invalidId = document.createElement("div");
    invalidId.className = `${prefix}-error`;
    document.body.append(invalidId);
    expect(window.getComputedStyle(invalidId).color).toBe("rgb(255, 137, 131)");
    document.documentElement.style.setProperty("--color-error", "#f46067");
    expect(window.getComputedStyle(invalidId).color).toBe("rgb(244, 96, 103)");
    document.documentElement.style.removeProperty("--color-error");
    document.documentElement.className = "skin-theme-clientpref-day";
    expect(window.getComputedStyle(iframe).colorScheme).toBe("light");
    expect(window.getComputedStyle(invalidId).color).toBe("rgb(179, 36, 36)");
    iframe.dispatchEvent(new window.Event("load"));
    expect(window.getComputedStyle(overlay).display).toBe("none");
});

it("uses Bandcamp provider theme defaults without overriding explicit colors", async () => {
    const document = await openWidget("Bandcamp", `
        <div class="bandcamp" data-id="123" data-layout="Slim"></div>
        <div class="bandcamp" data-id="456" data-layout="Slim" data-background-color="ffffff" data-link-color="aa0000"></div>
    `, "skin-theme-clientpref-night");
    const [byTheme, custom] = [...document.querySelectorAll("iframe")].map((iframe) => iframe.src);
    expect(byTheme).toContain("/bgcol=333333/linkcol=8ab4ff/");
    expect(custom).toContain("/bgcol=ffffff/linkcol=aa0000/");
    document.documentElement.className = "skin-theme-clientpref-day";
    expect(document.querySelector("iframe").src).toBe(byTheme);
});

it("lets Html5media native controls follow the skin without replacing the video", async () => {
    const document = await openWidget("Html5media", '<div class="widget-html5media-embed" data-media-url="/video.webm"></div>');
    const video = document.querySelector("video");
    expect(video.controls).toBe(true);
    expect(window.getComputedStyle(video).colorScheme).toBe("light");
    document.documentElement.className = "skin-theme-clientpref-night";
    expect(window.getComputedStyle(video).colorScheme).toBe("dark");
    expect(document.querySelector("video")).toBe(video);
});

it("lets LrcPlayer audio controls follow the skin without a user-agent override", async () => {
    const document = await openWidget("LrcPlayer", '<div class="lrcPlayer" data-audiosrc="/audio.ogg" data-title="Sample"></div>', "dark");
    await vi.waitFor(() => expect(document.querySelector("audio")?.controls).toBe(true));
    const audio = document.querySelector("audio");
    expect(audio.getAttribute("src")).toBe("https://example.org/audio.ogg");
    expect(window.getComputedStyle(audio).colorScheme).toBe("dark");
    document.documentElement.className = "skin-theme-clientpref-day";
    expect(window.getComputedStyle(audio).colorScheme).toBe("light");
    expect(document.querySelector("audio")).toBe(audio);
});

it.each([
    ["YouTube", '<span class="widget-youtube-embed" data-video-id="cAGN1USaUf8"></span>', "https://www.youtube.com/embed/cAGN1USaUf8"],
    ["Vimeo", '<span class="widget-vimeo-embed" data-video-id="8758454"></span>', "https://player.vimeo.com/video/8758454?title=0&byline=0&portrait=0&transparent=0"],
])("passes the scheme to the %s iframe without changing its URL", async (name, markup, url) => {
    const document = await openWidget(name, markup, "skin-theme-clientpref-night");
    const iframe = document.querySelector("iframe");
    expect(iframe.src).toBe(url);
    expect(window.getComputedStyle(iframe).colorScheme).toBe("dark");
    document.documentElement.className = "skin-theme-clientpref-day";
    expect(window.getComputedStyle(iframe).colorScheme).toBe("light");
    expect(document.querySelector("iframe")).toBe(iframe);
});

it.each(["spotify:track:4uLU6hMCjMI75M1A2tKUQC", "spotify:episode:7makk4oTQel546B0PZlDM5"])(
    "requests Spotify's dark player for %s without reloading on theme changes",
    async (id) => {
        const markup = `<div class="spotify" data-id="${id}"></div>`;
        const document = await openWidget("Spotify", markup, "dark");
        const iframe = document.querySelector("iframe");
        const src = iframe.src;
        expect(new URL(src).searchParams.get("theme")).toBe("0");
        document.documentElement.className = "skin-theme-clientpref-day";
        expect(iframe.src).toBe(src);
    },
);

it("requests Apple Music auto theme without losing its song parameter", async () => {
    const document = await openWidget("AppleMusic", '<div class="appleMusic" data-id="123" data-song="456"></div>');
    const src = new URL(document.querySelector("iframe").src);
    expect(src.searchParams.get("theme")).toBe("auto");
    expect(src.searchParams.get("i")).toBe("456");
    const originalLink = new URL(document.querySelector(".subinfo a").href);
    expect(originalLink.searchParams.get("theme")).toBe(null);
    expect(originalLink.searchParams.get("i")).toBe("456");
});

it.each([
    ["AppleMusic", "appleMusic", 'data-id="123" data-song="456"', "10px"],
    ["Spotify", "spotify", 'data-id="spotify:track:4uLU6hMCjMI75M1A2tKUQC"', "12px"],
])("clips %s iframe corners and its loading overlay in both schemes", async (name, prefix, data, radius) => {
    const document = await openWidget(name, `<div class="${prefix}" ${data}></div>`, "dark");
    const iframe = document.querySelector("iframe");
    const overlay = document.querySelector(".iframe-player-loading");
    for (const theme of ["dark", "skin-theme-clientpref-day"]) {
        document.documentElement.className = theme;
        expect(window.getComputedStyle(iframe).borderRadius).toBe(radius);
        expect(window.getComputedStyle(overlay).borderRadius).toBe(radius);
    }
});

it("matches unspecified Vimeo player sizes to oEmbed metadata without reloading", async () => {
    const ajax = vi.fn().mockResolvedValue({ width: 320, height: 320, html: "<ignored>" });
    const document = await openWidget("Vimeo", `
        <span class="widget-vimeo-embed" data-video-id="8758454"></span>
        <span class="widget-vimeo-embed" data-video-id="8758454" data-width="" data-height=""></span>
        <span class="widget-vimeo-embed" data-video-id="8758454" data-width="640" data-height="360"></span>
        <span class="widget-vimeo-embed" data-video-id="8758454" data-width="480"></span>
    `, "", undefined, ajax);
    const [first, sameVideo, explicit, widthOnly] = document.querySelectorAll("iframe");
    const src = first.src;
    await vi.waitFor(() => expect(first.style.aspectRatio).toBe("320 / 320"));
    expect(ajax).toHaveBeenCalledExactlyOnceWith({
        url: "https://vimeo.com/api/oembed.json",
        data: { url: "https://vimeo.com/8758454" },
        dataType: "json",
        timeout: 4000,
    });
    expect(window.getComputedStyle(first).height).toBe("auto");
    expect(window.getComputedStyle(first).maxWidth).toBe("100%");
    expect(sameVideo.style.aspectRatio).toBe("320 / 320");
    expect(first.src).toBe(src);
    expect(explicit.width).toBe("640");
    expect(explicit.height).toBe("360");
    expect(explicit.style.aspectRatio).toBe("");
    expect(widthOnly.width).toBe("480");
    expect(widthOnly.style.aspectRatio).toBe("");
});

it("retains Vimeo's fallback dimensions when metadata is unavailable or invalid", async () => {
    const ajax = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ width: 0, height: 300 });
    const document = await openWidget("Vimeo", `
        <span class="widget-vimeo-embed" data-video-id="8758454"></span>
        <span class="widget-vimeo-embed" data-video-id="9123456"></span>
    `, "", undefined, ajax);
    expect(ajax).toHaveBeenCalledTimes(2);
    // The widget's async jQuery iteration isn't awaited by openWidget.
    await setImmediate();
    const iframes = document.querySelectorAll("iframe");
    expect(iframes).toHaveLength(2);
    for (const iframe of iframes) {
        expect(iframe.width).toBe("400");
        expect(iframe.height).toBe("300");
        expect(iframe.style.aspectRatio).toBe("");
        expect(iframe.classList.contains("vimeo-auto-ratio")).toBe(false);
        expect(iframe.src).toContain("transparent=0");
    }
});

it.each([
    ["AppleMusic", "appleMusic", 'data-id="123" data-song="456"', "appleMusicCopyrightNotice", "music.apple.com", "660px"],
    ["Music163", "music163", 'data-id="123" data-align="center"', "music163CopyrightNotice", "music.163.com", "310px"],
    ["Spotify", "spotify", 'data-id="spotify:track:4uLU6hMCjMI75M1A2tKUQC"', "spotifyCopyrightNotice", "open.spotify.com", "250px"],
])("groups the %s provider link and translated copyright notice separately from the player stage", async (name, prefix, data, noticeClass, host, width) => {
    for (const [label, dialogText, selectVariant] of [
        ["著作权提示", "点击", (hans) => hans],
        ["著作權提示", "點擊", (_hans, hant) => hant],
    ]) {
        const document = await openWidget(name, `<div class="${prefix}" ${data}></div>`, "", selectVariant);
        const root = document.querySelector(`.${prefix}`);
        const stage = root.querySelector(":scope > .iframe-player-stage");
        const caption = root.querySelector(":scope > .subinfo");
        expect(root.classList.contains("iframe-player-audio")).toBe(true);
        expect(root.style.getPropertyValue("--iframe-player-audio-width")).toBe(width);
        expect(stage.querySelector("iframe").style.width).toBe(width);
        expect(stage.querySelector(".iframe-player-loading").style.width).toBe(width);
        expect(caption.querySelector("br")).toBeNull();
        expect(caption.querySelector(":scope > a > img")).not.toBeNull();
        const link = caption.querySelector(":scope > a");
        expect(new URL(link.href).host).toBe(host);
        const notice = caption.querySelector(`span > .${noticeClass}`);
        expect(notice.textContent).toBe(label);
        expect(notice.parentElement.textContent).toBe(`[${label}]`);
        window.oouiDialog = { alert: vi.fn() };
        notice.click();
        expect(window.oouiDialog.alert).toHaveBeenCalledOnce();
        expect(window.oouiDialog.alert.mock.calls[0][0]).toContain(dialogText);
        expect(window.oouiDialog.alert.mock.calls[0][0]).not.toMatch(/播放器右[侧側]/);
        window.close();
    }
});

it("logs a Bandcamp initialization failure without opening a native alert when OOUI is unavailable", async () => {
    ({ window } = new JSDOM("", { runScripts: "outside-only" }));
    const error = new Error("Widget initialization failed");
    window.$ = vi.fn(() => {
        throw error;
    });
    window.alert = vi.fn();
    const log = vi.spyOn(window.console, "error").mockImplementation(() => {});
    window.eval(await readWidget("Bandcamp", "script.js"));
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libOOUIDialog");
    initialize();
    expect(log).toHaveBeenCalledExactlyOnceWith("Bandcamp widget error:", error);
    expect(window.alert).not.toHaveBeenCalled();
});
