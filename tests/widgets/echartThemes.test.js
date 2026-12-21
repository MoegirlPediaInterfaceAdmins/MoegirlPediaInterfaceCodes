import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const scripts = Object.fromEntries(await Promise.all(["Echart", "BilibiliCollectorStatHistory"].map(async (name) => [
    name,
    await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8"),
])));

let window;
afterEach(() => window?.close());

const boot = async (name, skin, prefersDark, configurations = [{}]) => {
    const html = name === "Echart"
        ? configurations.map((config) => `<div class="echart-app"><div class="echart-data">${JSON.stringify(config)}</div><div class="echart-main"></div></div>`).join("")
        : '<div id="wgBilibiliCountStatHistoryCollector"></div>';
    ({ window } = new JSDOM(`<html class="${skin}"><body>${html}</body></html>`, { runScripts: "outside-only" }));
    const $ = jQueryFactory(window);
    $.getJSON = vi.fn().mockResolvedValue({ query: { statsHistory: [] } });
    const setOption = vi.fn();
    const connect = vi.fn();
    const init = vi.fn(() => ({ setOption }));
    Object.assign(window, {
        $,
        matchMedia: vi.fn(() => ({ matches: prefersDark })),
        libCachedCode: { loadFirst: vi.fn().mockResolvedValue(undefined) },
        IntersectionObserver: class {
            observe = () => {};
        },
        echarts: { init, connect },
    });
    window.eval(scripts[name]);
    await window.RLQ[0][1]();
    return { init, setOption, connect };
};

it.each([
    ["dark", false, "dark"],
    ["skin-theme-clientpref-night", false, "dark"],
    ["skin-theme-clientpref-os", true, "dark"],
    ["skin-theme-clientpref-os", false, undefined],
    ["skin-theme-clientpref-day", true, undefined],
])("uses the same initial theme in both widgets for %s (system dark: %s)", async (skin, prefersDark, theme) => {
    const generic = await boot("Echart", skin, prefersDark);
    expect(generic.init).toHaveBeenCalledExactlyOnceWith(expect.anything(), theme);
    window.close();
    const history = await boot("BilibiliCollectorStatHistory", skin, prefersDark);
    expect(history.init).toHaveBeenCalledTimes(12);
    expect(history.init.mock.calls.every(([, appliedTheme]) => appliedTheme === theme)).toBe(true);
    expect(history.connect).toHaveBeenCalledTimes(6);
    expect(history.setOption.mock.calls[0][0].toolbox.feature.myToolFullscreen.icon).toMatch(/^path:\/\//);
});

it("preserves explicit chart colors, fixed backgrounds, and darkMode overrides", async () => {
    const options = [
        { color: ["#123456"] },
        { baseOption: { backgroundColor: "#fff" } },
        { media: [{ option: { backgroundColor: "#fff" } }] },
        { darkMode: false },
        { darkMode: true, backgroundColor: "#000" },
        { backgroundColor: "transparent" },
    ];
    const { init, setOption } = await boot("Echart", "dark", false, options);
    expect(init.mock.calls.map(([, theme]) => theme)).toEqual(["dark", undefined, undefined, undefined, "dark", "dark"]);
    expect(setOption.mock.calls.map(([option]) => option)).toEqual(options);
});
