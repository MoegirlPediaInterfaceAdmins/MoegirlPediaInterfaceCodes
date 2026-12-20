import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import moment from "moment";
import { afterEach, expect, it, vi } from "vitest";

import { injectPlayerStyles, loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const initialize = async (name, html, configure, { withIntersectionObserver = true, theme = "", injectCss = false } = {}) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://example.test/" }));
    const $ = jQueryFactory(window);
    Object.assign(window, {
        $,
        moment,
        wgULS: (hans) => hans,
        mw: { hook: () => ({ add: (run) => run() }) },
    });
    if (theme) {
        window.document.documentElement.className = theme;
    }
    if (injectCss) {
        injectPlayerStyles(window, await readFile(new URL(`../../widgets/zh/${name}/style.css`, import.meta.url), "utf8"));
    }
    configure?.($);
    const usesLibPlayer = source.includes("ext.gadget.libIframePlayer");
    const playerHelper = usesLibPlayer
        ? loadIframePlayer(window, { withIntersectionObserver })
        : null;
    window.eval(source);
    await window.RLQ[0][1]();
    if (usesLibPlayer) {
        await setImmediate();
        playerHelper.latestObserver()?.triggerAll(true);
    }
    return { $, observers: playerHelper?.observers ?? [], playerHelper };
};

it("uses the same encoded Spotify playlist path for the player and the link", async () => {
    const id = "0123456789abcdefghijkl";
    const { $ } = await initialize("Spotify", `
        <div class="spotify" data-id="spotify:user:Alice &amp; Bob:playlist:${id}"></div>
        <div class="spotify" data-id="https://open.spotify.com/user/Alice%20%26%20Bob/playlist/${id}/?si=1"></div>
        <div class="spotify" data-id="spotify:episode:${id}"></div>
        <div class="spotify" data-id="spotify:track:short"></div>
    `);
    const path = `user/Alice%20%26%20Bob/playlist/${id}`;
    for (const element of $(".spotify").slice(0, 2)) {
        expect(element.querySelector("a").href).toBe(`https://open.spotify.com/${path}`);
        expect(element.querySelector("iframe").src).toBe(`https://open.spotify.com/embed/${path}`);
        expect(element.querySelector(".spotifyCopyrightNotice").textContent).toBe("著作权提示");
    }
    expect($("iframe").last().attr("src")).toBe(`https://open.spotify.com/embed-podcast/episode/${id}`);
    expect($(".spotify").last().text()).toContain("Invalid id");
});

it("sizes named Music163 songs like numeric songs and uses a valid album height", async () => {
    const { $ } = await initialize("Music163", `
        <div class="music163" data-id="10" data-type="song"></div>
        <div class="music163" data-id="11" data-type="2"></div>
        <div class="music163" data-id="12" data-type="album"></div>
        <div class="music163" data-id="13" data-type="album" data-height="350"></div>
    `);
    expect([...$("iframe")].map((frame) => frame.style.height)).toEqual(["86px", "86px", "450px", "350px"]);
});

it("synchronizes quoted brightness selectors without touching surrounding controls", async () => {
    const control = "<div class=\"HighBrightnessMod\" data-minimum-brightness=\"0.6\" data-selector='[data-mode=\"lyrics\"]'><span>歌词</span></div>";
    const { $ } = await initialize("HighBrightnessMod", `
        <nav data-mode="lyrics"></nav>
        <div class="mw-parser-output">${control}${control}<p data-mode="lyrics"></p></div>
    `);
    expect($("input").first().attr("min")).toBe("60");
    $("input").first().val(75).trigger("input");
    expect($("p")[0].style.filter).toBe("brightness(75%)");
    expect($("nav")[0].style.filter).toBe("");
    expect($("input").last().val()).toBe("75");
    expect($(".HighBrightnessMod").last().text()).toContain("歌词亮度：075%");
});

it("keeps statistics visible when the collector omits a channel", async () => {
    const { $ } = await initialize("BilibiliCollectorStat", '<div id="wgBilibiliCountStatCollector"></div>', (jquery) => {
        jquery.get = vi.fn()
            .mockResolvedValueOnce({ query: { code: 0, stats: { stats: { youtube: { Channel: { total: 2, top20: [["UC1", 1], ["UC2", 1]] } } } } } })
            .mockResolvedValueOnce({ query: { channels: { UC1: { data: { title: "Alice & Bob" } } } } });
    });
    expect([...$("a")].map((link) => link.textContent)).toEqual(["Alice & Bob", "UC2"]);
});

const audioWidgets = [
    {
        name: "AppleMusic",
        className: "appleMusic",
        markup: 'data-id="123" data-song="456"',
        host: "embed.music.apple.com",
    },
    {
        name: "Bandcamp",
        className: "bandcamp",
        markup: 'data-id="123" data-layout="Slim"',
        host: "bandcamp.com",
    },
    {
        name: "Music163",
        className: "music163",
        markup: 'data-id="10" data-type="song"',
        host: "music.163.com",
    },
    {
        name: "Soundcloud",
        className: "soundcloud",
        markup: 'data-id="321" data-layout="classic"',
        host: "w.soundcloud.com",
    },
    {
        name: "Spotify",
        className: "spotify",
        markup: 'data-id="spotify:track:4uLU6hMCjMI75M1A2tKUQC"',
        host: "open.spotify.com",
    },
];

it.each(audioWidgets)("loads $name directly without IntersectionObserver and clears its loading overlay", async ({ name, className, markup, host }) => {
    const { $, observers } = await initialize(name, `<div class="${className}" ${markup}></div>`, undefined, {
        withIntersectionObserver: false,
        injectCss: true,
    });
    $.fx.off = true;
    expect(observers).toHaveLength(0);
    const iframe = $("iframe")[0];
    expect(new URL(iframe.src).hostname).toBe(host);
    const overlay = $(".iframe-player-loading")[0];
    expect(window.getComputedStyle(overlay).display).not.toBe("none");
    iframe.dispatchEvent(new window.Event("load"));
    await vi.waitFor(() => expect(window.getComputedStyle(overlay).display).toBe("none"));
});

it("keeps Spotify's dark theme parameter when loading without IntersectionObserver", async () => {
    const { $ } = await initialize("Spotify", '<div class="spotify" data-id="spotify:track:4uLU6hMCjMI75M1A2tKUQC"></div>', undefined, {
        withIntersectionObserver: false,
        theme: "dark",
        injectCss: true,
    });
    expect(new URL($("iframe")[0].src).searchParams.get("theme")).toBe("0");
});

it.each(["auto", "350"])("keeps the Bandcamp loading overlay inside the player area for width=%s", async (width) => {
    const { $ } = await initialize("Bandcamp", `
        <div class="bandcamp" data-id="123" data-layout="Slim" data-width="${width}" data-height="120" data-link="https://bandcamp.example/album">
            <div class="subinfo"><a href="https://bandcamp.example/album">外链与说明</a></div>
        </div>`, undefined, { injectCss: true });
    const root = $(".bandcamp")[0];
    const stage = $(".iframe-player-stage")[0];
    const iframe = $(".bandcamp-iframe")[0];
    const overlay = $(".bandcamp-loading-overlay")[0];

    // 公共库创建的 stage 自带定位包含块：iframe 与遮罩同属 stage，遮罩因此只覆盖播放器区域
    expect(stage.parentElement).toBe(root);
    expect(iframe.parentElement).toBe(stage);
    expect(overlay.parentElement).toBe(stage);
    expect(stage.classList.contains("iframe-player-overlay-anchor")).toBe(false);
    expect(stage.contains(root.querySelector(".subinfo"))).toBe(false);
    expect(root.firstElementChild).toBe(stage);
    expect(iframe.style.width).toBe(width === "auto" ? "auto" : "350px");
    expect(overlay.style.width).toBe(width === "auto" ? "" : "350px");
    expect(overlay.style.height).toBe(iframe.style.height);
    expect(window.getComputedStyle(stage).position).toBe("relative");
});
