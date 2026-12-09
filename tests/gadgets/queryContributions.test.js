import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const counts = (all, in365Days, in180Days) => ({ all, "365d": in365Days, "180d": in180Days });
const history = (users) => JSON.stringify({
    generatedAt: "2026-12-02T08:00:00+08:00",
    since: { "365d": "2025-12-02T00:00:00+08:00", "180d": "2026-06-05T00:00:00+08:00" },
    users,
});

/**
 * 在 JSDOM 里加载小工具并点击「确认」。
 * @param { string | undefined } historyContent MediaWiki:GHIAHistory.json 的页面内容，undefined 表示页面不存在
 * @returns { Promise<{ window: Window, warn: Mock, requests: string[] }> }
 */
const load = async (historyContent) => {
    const { window } = new JSDOM('<form class="mw-htmlform-ooui-wrapper"><input name="target" value="AnnAngela"></form><div id="mw-content-text"></div>', { url: "https://zh.moegirl.org.cn/Special:Contributions", runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const warn = vi.fn();
    const requests = [];
    Object.assign(window, {
        $,
        mw: {
            config: { get: (keys) => {
                // 传键名数组时返回键值对象，传单个键名时返回该键的值
                const values = {
                    wgCanonicalSpecialPageName: "Contributions",
                    wgUserName: "Viewer",
                    libLocalizedNamespaces: { 0: "", 8: "MediaWiki", 274: "Widget" },
                    wgNamespaceIds: { widget: 274 },
                };
                return Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, values[key]])) : values[keys];
            } },
            log: { warn },
            msg: (key) => key,
            user: { getRights: () => Promise.resolve(["patrol"]) },
            Api: class {
                post = (params) => {
                    requests.push(params.list ?? params.titles);
                    return Promise.resolve(params.list === "usercontribs"
                        ? { query: { usercontribs: [{ ns: 0, title: "Main page" }] } }
                        : { query: { pages: historyContent === undefined ? [] : [{ title: "MediaWiki:GHIAHistory.json", revisions: [{ slots: { main: { content: historyContent } } }] }] } });
                };
            },
        },
    });
    window.document.querySelector("#mw-content-text").append(window.document.querySelector("form"));
    window.eval(await readFile(new URL("../../src/gadgets/queryContributions/Gadget-queryContributions.js", import.meta.url), "utf8"));
    // $(...) 的就绪回调异步执行，等面板插入后再点击
    await vi.waitFor(() => expect(window.document.querySelector("#confirmQueryContributions")).not.toBeNull());
    window.document.querySelector("#confirmQueryContributions").click();
    await vi.waitFor(() => expect(window.document.querySelector("#toChartQueryContributions")).not.toBeNull());
    return { window, warn, requests };
};

const mainTableRows = (window) => [...window.document.querySelectorAll("table.sortable tbody tr")].map((row) => [...row.cells].map((cell) => cell.textContent.trim()));
const githubTable = (window) => window.document.querySelector("table.wikitable:not(.sortable)");
const githubTableRows = (window) => [...githubTable(window).querySelectorAll("tbody tr")].map((row) => [...row.cells].map((cell) => cell.textContent.trim()));

test("按类型显示三个时间范围的计数，表头写明统计时间", async () => {
    const { window, warn } = await load(history({ "U:AnnAngela": { "interface": counts(2849, 397, 205), widget: counts(2, 2, 2) } }));
    try {
        expect(mainTableRows(window)).toEqual([["blanknamespace", "1", "0", "0", "1", "0"], ["MediaWiki", "2849", "0", "0", "0", "0"], ["Widget", "2", "0", "0", "0", "0"]]);
        expect(githubTable(window).querySelector("caption").textContent).toBe("来自 GitHub 仓库的编辑（统计于 2026-12-02 08:00）");
        expect([...githubTable(window).querySelectorAll("thead th")].map((cell) => cell.textContent)).toEqual(["类型", "总数", "过去365日内", "过去180日内"]);
        expect(githubTableRows(window)).toEqual([["界面代码", "2849", "397", "205"], ["Widget", "2", "2", "2"]]);
        expect(warn).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});

test("三个值都是 0 的类型不显示", async () => {
    const { window } = await load(history({ "U:AnnAngela": { "interface": counts(7, 0, 0), widget: counts(0, 0, 0) }, "U:Someone": { "interface": counts(0, 0, 0), widget: counts(1, 1, 1) } }));
    try {
        expect(mainTableRows(window)).toEqual([["blanknamespace", "1", "0", "0", "1", "0"], ["MediaWiki", "7", "0", "0", "0", "0"]]);
        expect(githubTableRows(window)).toEqual([["界面代码", "7", "0", "0"]]);
    } finally {
        window.close();
    }
});

test.each([
    ["页面不存在", undefined],
    ["文件里没有该用户", history({ "U:Someone": { "interface": counts(1, 1, 1), widget: counts(0, 0, 0) } })],
    ["内容仍是逐提交数组", JSON.stringify({ "U:AnnAngela": [{ commit: "deadbeef", datetime: "2026-01-02T03:04:05.000Z", changedFiles: 3 }] })],
    ["不是合法 JSON", "{"],
])("%s 时不显示 GitHub 表格，主表照常显示", async (_, content) => {
    const { window, warn } = await load(content);
    try {
        expect(mainTableRows(window)).toEqual([["blanknamespace", "1", "0", "0", "1", "0"]]);
        expect(githubTable(window)).toBeNull();
        expect(warn.mock.calls.length > 0).toBe(content === "{");
    } finally {
        window.close();
    }
});
