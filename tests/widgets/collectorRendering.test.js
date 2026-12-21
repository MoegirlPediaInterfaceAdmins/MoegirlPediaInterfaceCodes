import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import moment from "moment";
import { expect, it, vi } from "vitest";

const configs = [
    { name: "YoutubeCount", className: "youtubeCount", field: "youtube-count", result: "videos", id: "abcdefghijA", missing: "abcdefghijE", count: "viewCount" },
    { name: "YoutubeChannel", className: "youtubeChannel", field: "youtube-channel", result: "channels", id: "UCabcdefghijklmnopqrstuA", missing: "UCabcdefghijklmnopqrstuQ", count: "subscriberCount" },
    { name: "NiconicoCount", className: "niconicoCount", field: "niconico-count", result: "videos", id: "sm1234", missing: "sm1235", count: "view_counter" },
];

const openWidget = async ({ name, className, field, id }) => {
    const { window } = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only", url: "https://mzh.moegirl.org.cn/" });
    const $ = jQueryFactory(window);
    // MediaWiki 的 jQuery 3 集合仍提供 push；测试环境使用 jQuery 4。
    $.fn.push ??= Array.prototype.push;
    Object.assign(window, {
        $,
        moment: (value) => moment.utc(value),
        wgULS: (simplified) => simplified,
        wgUVS: (simplified) => simplified,
        mw: { config: { get: (key) => key === "wgPageName" ? "统计 < 10 & 示例" : 0 }, loader: { using: () => Promise.resolve() } },
    });
    vi.spyOn(window.console, "error").mockReturnValue(undefined);
    window.eval(await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8"));
    const entry = window.RLQ[0];
    return {
        window,
        $,
        run: Array.isArray(entry) ? entry[1] : entry,
        add: (type, { target = id, format = "toFixed", decimals, noTime = false } = {}) => {
            const node = window.document.createElement("span");
            node.className = className;
            node.setAttribute(`data-${field}-id`, target);
            node.setAttribute(`data-${field}-type`, type);
            const timeField = field === "youtube-channel" ? "youtube-count" : field;
            node.setAttribute(`data-${timeField}-onlyTime`, "false");
            node.setAttribute(`data-${timeField}-noTime`, String(noTime));
            node.dataset.format = format;
            node.dataset.dateFormat = "YYYY-MM-DD";
            if (decimals) {
                node.dataset.decimalLength = decimals;
            }
            window.document.body.append(node);
            return node;
        },
    };
};

it.each(configs)("$name preserves loading, values, timestamps, number formats and no-data structure", async (config) => {
    const { window, $, run, add } = await openWidget(config);
    try {
        const title = add("title");
        const total = add(config.count, { format: "separate", noTime: true });
        const fixed = add(config.count, { decimals: "101" });
        const missing = add("title", { target: config.missing });
        $.ajax = ({ success }) => {
            expect(title.firstElementChild.localName).toBe("i");
            expect(title.textContent).toBe("加载中……");
            success({
                query: {
                    code: 0,
                    [config.result]: {
                        [config.id]: { status: "ok", time: "2026-08-09", data: { title: "A & B < 10", [config.count]: 12345 } },
                        [config.missing]: { status: "error" },
                    },
                },
                requestId: "A & B",
            });
        };
        await run();
        expect([...title.children].map(({ localName }) => localName)).toEqual(["span", "sub"]);
        expect(title.firstElementChild.textContent).toBe("A & B < 10");
        expect(title.lastElementChild.textContent).toBe("(2026-08-09)");
        expect(total.children).toHaveLength(1);
        expect(total.textContent).toBe("12,345");
        expect(fixed.firstElementChild.textContent).toBe("1.23万");
        expect(missing.firstElementChild.localName).toBe("span");
        expect(missing.textContent).toBe(`(${config.missing} 无数据，requestId A & B)`);
        expect(missing.style.fontStyle).toBe("italic");
    } finally {
        window.close();
    }
});

it("keeps the channel rate-limit help link and copies it to every result", async () => {
    const { window, $, run, add } = await openWidget(configs[1]);
    try {
        const nodes = Array.from({ length: 301 }, () => add("title"));
        $.ajax = ({ error }) => {
            error({ status: 429, state: () => "rejected" });
        };
        await run();
        for (const node of [nodes[0], nodes[300]]) {
            expect(node.textContent).toContain("统计 < 10 & 示例");
            expect(node.children).toHaveLength(1);
            const link = node.firstElementChild;
            expect(link.localName).toBe("a");
            expect(link.textContent).toBe("提问求助区");
            expect(link.target).toBe("_blank");
            expect(link.className).toBe("external");
            expect(new URL(link.href).searchParams.get("section")).toBe("new");
        }
    } finally {
        window.close();
    }
});

it.each(configs)("$name keeps network diagnostics when jqXHR rejects", async (config) => {
    const { window, $, run, add } = await openWidget(config);
    try {
        const output = add("title");
        $.ajax = ({ error }) => {
            const request = $.Deferred();
            const xhr = request.promise({ status: 503, responseText: "Service A & Service B: load < 10" });
            xhr.fail(error);
            request.reject(xhr);
            return xhr;
        };
        await run();
        expect(output.children).toHaveLength(0);
        expect(output.textContent).toContain(`${config.name} 运行错误`);
        expect(output.textContent).toContain("Service A & Service B: load < 10");
    } finally {
        window.close();
    }
});

it.each(configs)("$name resolves missing records and errors even without a query object", async (config) => {
    const { window, $, run, add } = await openWidget(config);
    try {
        const output = add("title");
        $.ajax = ({ success }) => success({ query: { code: 0, [config.result]: {} } });
        await run();
        expect(output.textContent).toContain("无数据");
        $.ajax = ({ success }) => success({ error: true, requestId: "Q & A" });
        await run();
        expect(output.textContent).toContain("请求数据出错，requestId Q & A");
    } finally {
        window.close();
    }
});

it("plots the first sample and daily change of each historical collector series", async () => {
    const { window, $, run } = await openWidget({ name: "BilibiliCollectorStatHistory" });
    try {
        window.document.body.innerHTML = '<div id="wgBilibiliCountStatHistoryCollector"></div>';
        const options = [];
        window.echarts = { init: () => ({ setOption: (option) => options.push(option) }), connect: vi.fn() };
        window.IntersectionObserver = class {
            observe = vi.fn();
        };
        const statsHistory = [1, 2].map((i) => {
            const video = { Video: { top20: [["sample", i]] } };
            return {
                time: `2026-01-0${i}`,
                stats: {
                    bilibili: { ...video, UP: { [i === 1 ? "top10" : "top20"]: [[17, i]] } },
                    youtube: { ...video, Channel: { top20: [["channel", i]] } },
                    niconico: video,
                },
            };
        });
        $.getJSON = vi.fn().mockResolvedValueOnce({ query: { statsHistory } }).mockResolvedValueOnce({ query: { users: { mid: { 17: {} } } } });
        const injectVerifiedScript = vi.fn().mockResolvedValue(undefined);
        const loadFirst = vi.fn((urls, load) => load(urls[0]));
        window.libCachedCode = { injectVerifiedScript, loadFirst };
        await run();
        expect(loadFirst).toHaveBeenCalledWith([
            "https://unpkg.byted-static.com/echarts/6.1.0/dist/echarts.min.js",
            "https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js",
        ], expect.any(Function));
        expect(injectVerifiedScript).toHaveBeenCalledExactlyOnceWith(
            "https://unpkg.byted-static.com/echarts/6.1.0/dist/echarts.min.js",
            "sha256-tmslrrTfhOMxmdwhaUAU0zbSIsvZ3rDlp8FL1qoND9A=",
            15000,
            { revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 },
        );
        expect(options).toHaveLength(12);
        expect(options[2].series[0].name).toBe("B站UP - 17");
        for (let i = 2; i < options.length; i += 2) {
            expect(options[i].tooltip.renderMode).toBe("richText");
            expect(options[i].series[0].data.map(([date, value]) => [date.toISOString().slice(0, 10), value])).toEqual([["2026-01-01", 1], ["2026-01-02", 2]]);
            expect(options[i + 1].series[0].data.map(([, value]) => value)).toEqual([1]);
        }
    } finally {
        window.close();
    }
});
