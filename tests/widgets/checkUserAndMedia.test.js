import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const setup = async (name, html) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    ({ window } = new JSDOM(`<!doctype html>${html}`, { runScripts: "outside-only", url: "https://wiki.example/" }));
    const $ = window.$ = jQueryFactory(window);
    $.fx.off = true;
    window.wgULS = (hans) => hans;
    const usesLibPlayer = source.includes("ext.gadget.libIframePlayer");
    const playerHelper = usesLibPlayer ? loadIframePlayer(window) : null;
    window.eval(source);
    const [[, initialize]] = window.RLQ;
    return {
        $,
        initialize: async () => {
            await initialize();
            if (usesLibPlayer) {
                await setImmediate();
                playerHelper.latestObserver().triggerAll(true);
            }
        },
    };
};

it("keeps BatchCheckUser results private and automatically looks up IPs only when a check is submitted with location enabled", async () => {
    const { $, initialize } = await setup("BatchCheckUser", '<div id="mw-content-text"></div>');
    const address = "1.1.1.1";
    const timestamp = "2025-01-01T00:00:00Z";
    const post = vi.fn(({ list, curequest }) => {
        if (list === "abuselog") {
            return { query: { abuselog: [{ ip: address, timestamp }] } };
        }
        const records = curequest === "userips" ? [] : [{ name: "Example", timestamp, agents: ["Example Browser"] }];
        return { query: { checkuser: records } };
    });
    const geo = vi.spyOn($, "ajax").mockResolvedValue({ query: { result: { qqwry: "Example & Co." } } });
    let options;
    const vue = {
        createMwApp: (config) => {
            options = config;
            return { component: vi.fn(), mount: vi.fn() };
        },
    };
    window.wgULS = (hans) => hans;
    window.mw = {
        config: { get: (name) => ({ wgPageName: "MediaWiki:BatchCheckUser", wgUserGroups: ["checkuser"] })[name] },
        Api: class {
            post = post;
        },
        user: { tokens: { get: () => "example" } },
        util: { getUrl: (name) => `/${encodeURIComponent(name)}`, addCSS: vi.fn() },
        html: { escape: (text) => $("<span>").text(text).html().replaceAll('"', "&quot;") },
        loader: {
            getState: () => "ready",
            using: (_, handler) => handler ? handler((module) => module === "vue" ? vue : {}) : Promise.resolve(),
        },
    };
    await initialize();
    const page = { ...options.data(), ...options.methods, normalizedUsersList: ["Example"], combinedReason: "Example" };
    expect(page.usingGeo).toBe(true);
    expect(geo).not.toHaveBeenCalled();
    await page.submitCheck();
    expect(page.resultCards[0].ipCardsHtml).toContain("Example Browser");
    expect(geo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: { ip: address }, dataType: "json", jsonp: false }));
    expect(page.resultCards[0].ipCardsHtml).toContain("Example &amp; Co.");
    for (const name of ["checkedUsers", "checkedIPs", "checkedAbuselogs", "ipGeos"]) {
        expect(window[name]).toBeUndefined();
    }
    page.usingGeo = false;
    await page.submitCheck();
    expect(page.resultCards[0].ipCardsHtml).not.toContain("Example &amp; Co.");
    expect(geo).toHaveBeenCalledTimes(1);
    expect(window.document.querySelector("script")).toBeNull();
    expect(post).toHaveBeenCalledTimes(3);
    page.usingAbuselog = false;
    await page.submitCheck();
    expect(page.resultCards[0].rejected).toBe(true);
});

it.each([["AcfunVideo", "acfun", "ac1234"], ["YoukuVideo", "youku", "X1234"]])("handles missing IDs and toggles %s on normal clicks", async (name, prefix, id) => {
    const { $, initialize } = await setup(name, `
        <div class="${prefix}-video-container"></div>
        <div class="${prefix}-video-container" data-id="${id}">
            <div class="${prefix}-title"><span class="${prefix}-toggle">显示视频</span></div>
            <div class="${prefix}-iframe-container" style="display:none"></div>
        </div>`);
    window.mw = { hook: () => ({ add: (run) => run() }) };
    initialize();
    expect($("i").text()).toBe("id错误");
    const toggle = $(`.${prefix}-toggle`);
    toggle.trigger("click");
    expect(toggle.text()).toBe("隐藏视频");
    toggle.trigger("click");
    expect(toggle.text()).toBe("显示视频");
});

it("updates the floating map when scrolling directly to the next map", async () => {
    const { $, initialize } = await setup("KancolleFloatingMap", `
        <div id="mw-content-text"><div class="mw-parser-output">
            <h2><span class="mw-headline">A</span></h2><div class="KCmap">Map A</div>
            <h2 data-top="200"><span class="mw-headline">B</span></h2><div data-top="240" class="KCmap">Map B</div>
            <h2 data-top="500">C</h2>
        </div></div>`);
    const position = function () {
        return { top: Number(this[0]?.dataset.top || 0) };
    };
    $.fn.position = position;
    $.fn.offset = position;
    const scroll = vi.spyOn($.fn, "scrollTop").mockReturnValue(100);
    initialize();
    expect($(".KCMap").text()).toBe("Map A");
    scroll.mockReturnValue(300);
    $(window).triggerHandler("scroll");
    expect($(".KCMap").text()).toBe("Map B");
    $("#closeKCMap").trigger("click");
    expect($("#closeKCMap")[0].style.transform).toBe("rotate(-225deg)");
});

it("continues rendering FateCalculator controls after a malformed field", async () => {
    const { $, initialize } = await setup("FateCalculator", `
        <div class="fcRoot" id="fc">
            <div class="fcNeedSelect" data-id="luck"></div>
            <div class="fcNeedSelect" data-id="star" data-kv='[[1,"One"]]'></div>
            <div id="fcError"></div>
        </div>`);
    let calculate;
    window.OO = { ui: {
        ButtonWidget: class {
            $element = $("<button>");
            on = (_, handler) => {
                calculate = handler;
            };
        },
        DropdownWidget: class {
            $element = $("<select>");
            getMenu = () => ({ getSelectedItem: () => null });
        },
        MenuOptionWidget: class {},
    } };
    initialize();
    expect($("select")).toHaveLength(1);
    calculate();
    expect($("#fcError").text()).toContain("请选择");
});

it("allows Soundcloud to initialize before ResourceLoader is ready", async () => {
    const { $, initialize } = await setup("Soundcloud", '<div class="soundcloud" data-id="321" data-layout="classic"></div>');
    window.mw = { hook: () => ({ add: (run) => run() }) };
    await initialize();
    expect(new URL($("iframe")[0].src).searchParams.get("url")).toBe("https://api.soundcloud.com/tracks/321");
});

it("isolates missing values in collector settings and renders neighboring values", async () => {
    const { $, initialize } = await setup("BilibiliCollectorSetting", `
        <span class="bilibiliCollectorSetting" data-property="maxUpdateTimesPerMinuteConfig.lowFrequency" data-key="video"></span>
        <span class="bilibiliCollectorSetting" data-property="maxUpdateTimesPerMinuteConfig.highFrequencyWithProxyNode" data-key="video"></span>`);
    window.mw = { config: { get: () => "Template:BilibiliCount" } };
    window.wgULS = (hans) => hans;
    $.ajax = ({ success }) => success({ query: { setting: { proxyNode: 2, maxUpdateTimesPerMinuteConfig: { highFrequency: { video: 3 } } } } });
    initialize();
    expect($("span")[0].classList.contains("error")).toBe(true);
    expect($("span")[1].innerText).toBe("6 次/分钟");
});
