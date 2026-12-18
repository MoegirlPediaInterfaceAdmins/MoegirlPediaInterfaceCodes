import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import moment from "moment";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const initialize = async (name, html, configure) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://example.test/" }));
    const $ = jQueryFactory(window);
    Object.assign(window, {
        $,
        moment,
        wgULS: (hans) => hans,
        mw: { hook: () => ({ add: (run) => run() }) },
    });
    configure?.($);
    const usesLibPlayer = source.includes("ext.gadget.libIframePlayer");
    const playerHelper = usesLibPlayer ? loadIframePlayer(window) : null;
    window.eval(source);
    await window.RLQ[0][1]();
    if (usesLibPlayer) {
        await setImmediate();
        playerHelper.latestObserver().triggerAll(true);
    }
    return $;
};

it("uses the same encoded Spotify playlist path for the player and the link", async () => {
    const id = "0123456789abcdefghijkl";
    const $ = await initialize("Spotify", `
        <div class="spotify" data-id="spotify:user:Alice &amp; Bob:playlist:${id}"></div>
        <div class="spotify" data-id="https://open.spotify.com/user/Alice%20%26%20Bob/playlist/${id}/?si=1"></div>
        <div class="spotify" data-id="spotify:episode:${id}"></div>
        <div class="spotify" data-id="spotify:track:short"></div>
    `);
    const path = `user/Alice%20%26%20Bob/playlist/${id}`;
    for (const element of $(".spotify").slice(0, 2)) {
        expect(element.querySelector("a").href).toBe(`https://open.spotify.com/${path}`);
        expect(element.querySelector("iframe").src).toBe(`https://open.spotify.com/embed/${path}`);
        expect(element.querySelector(".spotifyCopyrightNotice").textContent).toBe("会员提示");
    }
    expect($("iframe").last().attr("src")).toBe(`https://open.spotify.com/embed-podcast/episode/${id}`);
    expect($(".spotify").last().text()).toContain("Invalid id");
});

it("sizes named Music163 songs like numeric songs and uses a valid album height", async () => {
    const $ = await initialize("Music163", `
        <div class="music163" data-id="10" data-type="song"></div>
        <div class="music163" data-id="11" data-type="2"></div>
        <div class="music163" data-id="12" data-type="album"></div>
        <div class="music163" data-id="13" data-type="album" data-height="350"></div>
    `);
    expect([...$("iframe")].map((frame) => frame.style.height)).toEqual(["86px", "86px", "450px", "350px"]);
});

it("synchronizes quoted brightness selectors without touching surrounding controls", async () => {
    const control = "<div class=\"HighBrightnessMod\" data-minimum-brightness=\"0.6\" data-selector='[data-mode=\"lyrics\"]'><span>歌词</span></div>";
    const $ = await initialize("HighBrightnessMod", `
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
    const $ = await initialize("BilibiliCollectorStat", '<div id="wgBilibiliCountStatCollector"></div>', (jquery) => {
        jquery.get = vi.fn()
            .mockResolvedValueOnce({ query: { code: 0, stats: { stats: { youtube: { Channel: { total: 2, top20: [["UC1", 1], ["UC2", 1]] } } } } } })
            .mockResolvedValueOnce({ query: { channels: { UC1: { data: { title: "Alice & Bob" } } } } });
    });
    expect([...$("a")].map((link) => link.textContent)).toEqual(["Alice & Bob", "UC2"]);
});
