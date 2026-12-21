import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const counts = (all, in365Days, in180Days) => ({ all, "365d": in365Days, "180d": in180Days });
const history = (users, generatedAt = "2026-12-02T08:00:00+08:00") => JSON.stringify({
    // 传入 null 时不写这个键，用来构造没有统计时间的文件
    ...generatedAt === null ? {} : { generatedAt },
    since: { "365d": "2025-12-02T00:00:00+08:00", "180d": "2026-06-05T00:00:00+08:00" },
    users,
});
// 贡献列表的返回里没有 continue，所以小工具只查一次贡献列表，另外查一次历史文件
const expectedRequests = ["usercontribs", "MediaWiki:GHIAHistory.json"];

const defaultNamespacesBySite = {
    zh: { 0: "", 4: "萌娘百科", 5: "萌娘百科讨论", 6: "文件", 8: "MediaWiki", 274: "Widget" },
    commons: { 0: "", 4: "萌娘共享", 5: "萌娘共享讨论", 6: "文件", 8: "MediaWiki", 274: "Widget" },
};

/**
 * 在 JSDOM 里加载小工具并点击「确认」。
 * @param { string | undefined } historyContent MediaWiki:GHIAHistory.json 的页面内容，undefined 表示页面不存在
 * @param { boolean } traditional 是否使用繁體介面
 * @param { object } options 测试站点及请求入口
 * @returns { Promise<{ window: Window, warn: Mock, requests: string[] }> }
 */
const load = async (historyContent, traditional = false, { host = "zh.moegirl.org.cn", button = "#confirmQueryContributions", foreignApi, configure, onLoading, localNamespaces, namespacesBySite, legacyNamespaces = false, afterClick = "#toChartQueryContributions" } = {}) => {
    const { window } = new JSDOM('<form class="mw-htmlform-ooui-wrapper"><input name="target" value="AnnAngela"></form><div id="mw-content-text"></div>', { url: `https://${host}/Special:Contributions`, runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const warn = vi.fn();
    const requests = [];
    const localSite = ["zh.moegirl.org.cn", "mzh.moegirl.org.cn"].includes(host) ? "zh" : "commons";
    const localizedNamespaces = localNamespaces
        ? { zh: { ...localNamespaces }, commons: { ...localNamespaces } }
        : {
            zh: { ...defaultNamespacesBySite.zh, ...namespacesBySite?.zh },
            commons: { ...defaultNamespacesBySite.commons, ...namespacesBySite?.commons },
        };
    Object.assign(window, {
        $,
        wgULS: (hans, hant) => traditional ? hant : hans,
        mw: {
            config: { get: (keys) => {
                // 传键名数组时返回键值对象，传单个键名时返回该键的值
                const values = {
                    wgCanonicalSpecialPageName: "Contributions",
                    wgUserName: "Viewer",
                    libLocalizedNamespaces: localizedNamespaces[localSite],
                    ...legacyNamespaces ? {} : { libLocalizedNamespacesBySite: localizedNamespaces },
                    wgNamespaceIds: { widget: 274 },
                };
                return Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, values[key]])) : values[keys];
            } },
            log: { warn },
            msg: (key) => key,
            user: { getRights: () => Promise.resolve(["patrol"]) },
            ForeignApi: foreignApi,
            Api: class {
                post = (params) => {
                    requests.push(params.list ?? params.titles);
                    // 只在标题恰好是 MediaWiki:GHIAHistory.json 时返回页面内容，其他标题按页面不存在处理；
                    // 小工具多发或发错请求时，用例会因为拿不到历史数据或请求序列不符而失败
                    const isHistoryQuery = params.titles === "MediaWiki:GHIAHistory.json" && historyContent !== undefined;
                    return Promise.resolve(params.list === "usercontribs"
                        ? { query: { usercontribs: [{ ns: 0, title: "Main page" }] } }
                        : { query: { pages: isHistoryQuery ? [{ title: "MediaWiki:GHIAHistory.json", revisions: [{ slots: { main: { content: historyContent } } }] }] : [] } });
                };
            },
        },
    });
    configure?.(window, requests);
    window.document.querySelector("#mw-content-text").append(window.document.querySelector("form"));
    window.eval(await readFile(new URL("../../src/gadgets/queryContributions/Gadget-queryContributions.js", import.meta.url), "utf8"));
    // $(...) 的就绪回调异步执行，等面板插入后再点击
    await vi.waitFor(() => expect(window.document.querySelector("#confirmQueryContributions")).not.toBeNull());
    window.document.querySelector(button)?.click();
    onLoading?.(window);
    await vi.waitFor(() => expect(window.document.querySelector(afterClick)).not.toBeNull());
    return { window, warn, requests };
};

const mainTableRows = (window) => [...window.document.querySelectorAll("table.sortable tbody tr")].map((row) => [...row.cells].map((cell) => cell.textContent.trim()));
const githubTable = (window) => window.document.querySelector("table.wikitable:not(.sortable)");
const githubTableRows = (window) => [...githubTable(window).querySelectorAll("tbody tr")].map((row) => [...row.cells].map((cell) => cell.textContent.trim()));

test("按类型显示三个时间范围的计数，表头写明统计时间", async () => {
    const { window, warn, requests } = await load(history({ "U:AnnAngela": { "interface": counts(2849, 397, 205), widget: counts(2, 2, 2) } }));
    try {
        expect(requests).toEqual(expectedRequests);
        expect(mainTableRows(window)).toEqual([["blanknamespace", "1", "0", "0", "1", "0"], ["MediaWiki", "2849", "0", "0", "0", "0"], ["Widget", "2", "0", "0", "0", "0"]]);
        expect(githubTable(window).querySelector("caption").textContent).toBe("来自 GitHub 仓库的编辑（统计于 2026-12-02 08:00）");
        expect([...githubTable(window).querySelectorAll("thead th")].map((cell) => cell.textContent)).toEqual(["类型", "总数", "过去365日内", "过去180日内"]);
        expect(githubTableRows(window)).toEqual([["界面代码", "2849", "397", "205"], ["Widget", "2", "2", "2"]]);
        expect(warn).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});

test("繁體介面顯示繁體的 GitHub 貢獻表", async () => {
    const { window } = await load(history({ "U:AnnAngela": { "interface": counts(7, 1, 0), widget: counts(2, 2, 2) } }), true);
    try {
        expect(githubTable(window).querySelector("caption").textContent).toBe("來自 GitHub 儲存庫的編輯（統計於 2026-12-02 08:00）");
        expect([...githubTable(window).querySelectorAll("thead th")].map((cell) => cell.textContent)).toEqual(["類型", "總數", "過去365日內", "過去180日內"]);
        expect(githubTableRows(window)).toEqual([["介面程式碼", "7", "1", "0"], ["Widget", "2", "2", "2"]]);
    } finally {
        window.close();
    }
});

test("三个值都是 0 的类型不显示", async () => {
    const { window, requests } = await load(history({ "U:AnnAngela": { "interface": counts(7, 0, 0), widget: counts(0, 0, 0) }, "U:Someone": { "interface": counts(0, 0, 0), widget: counts(1, 1, 1) } }));
    try {
        expect(requests).toEqual(expectedRequests);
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
    const { window, warn, requests } = await load(content);
    try {
        expect(requests).toEqual(expectedRequests);
        expect(mainTableRows(window)).toEqual([["blanknamespace", "1", "0", "0", "1", "0"]]);
        expect(githubTable(window)).toBeNull();
        expect(warn.mock.calls.length > 0).toBe(content === "{");
    } finally {
        window.close();
    }
});

test.each([
    ["缺少 generatedAt", null],
    ["generatedAt 不是合法时间", "not a date"],
])("%s 时表格照常显示，标题不写统计时间", async (_, generatedAt) => {
    const { window, warn, requests } = await load(history({ "U:AnnAngela": { "interface": counts(7, 1, 0), widget: counts(2, 2, 2) } }, generatedAt));
    try {
        expect(requests).toEqual(expectedRequests);
        expect(githubTable(window).querySelector("caption").textContent).toBe("来自 GitHub 仓库的编辑");
        expect(githubTableRows(window)).toEqual([["界面代码", "7", "1", "0"], ["Widget", "2", "2", "2"]]);
        expect(warn).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});

test.each(["zh.moegirl.org.cn", "mzh.moegirl.org.cn"])("%s 主站可按共享站权限分页查询，并使用 libStandardMessages 命名空间名称", async (host) => {
    const requestsToCommons = [];
    const { window, requests } = await load(undefined, false, {
        host,
        button: "#queryCommonsContributions",
        localNamespaces: { 0: "", 6: "文件", 8: "MediaWiki", 274: "Widget" },
        foreignApi: class {
            constructor(url) {
                expect(url).toBe("https://commons.moegirl.org.cn/api.php");
            }

            get = (params) => {
                requestsToCommons.push(params);
                return Promise.resolve({ query: { userinfo: { rights: [] } } });
            };

            post = (params) => {
                requestsToCommons.push(params);
                return Promise.resolve({
                    query: { usercontribs: [{ ns: 6, title: "File:Example.svg", ...params.uccontinue ? {} : { "new": "" } }] },
                    ...params.uccontinue ? {} : { "continue": { "continue": "-||", uccontinue: "next" } },
                });
            };
        },
    });
    try {
        expect(requests).toEqual([]);
        expect(requestsToCommons).toEqual([
            expect.objectContaining({ meta: "userinfo", uiprop: "rights", assertuser: "Viewer", formatversion: 2 }),
            expect.objectContaining({ list: "usercontribs", assertuser: "Viewer", ucuser: "AnnAngela", uclimit: "max", ucprop: "title|flags" }),
            expect.objectContaining({ list: "usercontribs", "continue": "-||", uccontinue: "next" }),
        ]);
        expect(mainTableRows(window)).toEqual([["文件", "2", "1", "1"]]);
        expect(window.document.querySelector(".cdx-card").textContent).toContain("在共享站未被删除的编辑共有 2 次");
        expect(githubTable(window)).toBeNull();
    } finally {
        window.close();
    }
});

test("共享站跨站请求失败后，仍可改查本站", async () => {
    const { window, requests, warn } = await load(undefined, false, {
        button: "#queryCommonsContributions",
        afterClick: "[role='alert']",
        foreignApi: class {
            get = () => Promise.reject(new Error("assertuserfailed"));
        },
    });
    try {
        expect(window.document.querySelector("[role='alert']").textContent).toContain("无法查询共享站贡献");
        expect(warn).toHaveBeenCalledOnce();
        expect(requests).toEqual([]);
        window.document.querySelector("#confirmQueryContributions").click();
        await vi.waitFor(() => expect(mainTableRows(window)).toEqual([["blanknamespace", "1", "0", "0", "1", "0"]]));
        expect(requests).toEqual(expectedRequests);
    } finally {
        window.close();
    }
});

test("在共享站上四个入口可见，共享站按钮仍请求本地 API", async () => {
    const { window, requests } = await load(undefined, false, { host: "commons.moegirl.org.cn", button: "#queryCommonsContributions" });
    try {
        expect(requests).toEqual(["usercontribs"]);
    } finally {
        window.close();
    }
});

test("在共享站点中文站按钮走中文站 API", async () => {
    const { window, requests } = await load(undefined, false, {
        host: "commons.moegirl.org.cn",
        foreignApi: class {
            constructor(url) {
                expect(url).toBe("https://mzh.moegirl.org.cn/api.php");
            }

            get = () => Promise.resolve({ query: { userinfo: { rights: [] } } });

            post = (params) => Promise.resolve({ query: params.list === "usercontribs" ? { usercontribs: [] } : { pages: [] } });
        },
    });
    try {
        expect(requests).toEqual([]);
        expect(window.document.querySelector(".cdx-card").textContent).toContain("在中文站未被删除的编辑共有 0 次");
    } finally {
        window.close();
    }
});

test.each([
    ["zh.moegirl.org.cn", "#queryCommonsContributions", "https://commons.moegirl.org.cn/api.php", "萌娘共享"],
    ["commons.moegirl.org.cn", "#confirmQueryContributions", "https://mzh.moegirl.org.cn/api.php", "萌娘百科"],
])("%s 跨站查询使用目标站点的 Project 命名空间名称", async (host, button, endpoint, project) => {
    const { window } = await load(undefined, false, {
        host,
        button,
        foreignApi: class {
            constructor(url) {
                expect(url).toBe(endpoint);
            }

            get = () => Promise.resolve({ query: { userinfo: { rights: [] } } });

            post = (params) => Promise.resolve({
                query: params.list === "usercontribs"
                    ? { usercontribs: [{ ns: 4, title: `${project}:Example` }, { ns: 5, title: `${project}讨论:Example` }] }
                    : { pages: [] },
            });
        },
    });
    try {
        expect(mainTableRows(window)).toEqual([[project, "1", "1", "0"], [`${project}讨论`, "1", "1", "0"]]);
    } finally {
        window.close();
    }
});

test("合并查询中两站的 Project 命名空间名称分别显示", async () => {
    const { window } = await load(undefined, false, {
        button: "#queryMergedContributions",
        configure: (window) => {
            window.mw.Api = class {
                post = (params) => Promise.resolve({
                    query: params.list === "usercontribs"
                        ? { usercontribs: [{ ns: 4, title: "萌娘百科:甲" }, { ns: 5, title: "萌娘百科讨论:乙" }] }
                        : { pages: [] },
                });
            };
        },
        foreignApi: class {
            get = () => Promise.resolve({ query: { userinfo: { rights: [] } } });

            post = () => Promise.resolve({ query: { usercontribs: [{ ns: 4, title: "萌娘共享:丙" }, { ns: 5, title: "萌娘共享讨论:丁" }] } });
        },
    });
    try {
        expect(mainTableRows(window)).toEqual([
            ["萌娘百科", "1", "1", "0"],
            ["萌娘共享", "1", "1", "0"],
            ["萌娘百科讨论", "1", "1", "0"],
            ["萌娘共享讨论", "1", "1", "0"],
        ]);
    } finally {
        window.close();
    }
});

test("旧版 libStandardMessages 缓存下本站查询回退到 libLocalizedNamespaces", async () => {
    const { window } = await load(undefined, false, {
        localNamespaces: { 0: "", 4: "旧版项目", 5: "旧版项目讨论" },
        legacyNamespaces: true,
        configure: (window) => {
            window.mw.user.getRights = () => Promise.resolve([]);
            window.mw.Api = class {
                post = (params) => Promise.resolve({
                    query: params.list === "usercontribs"
                        ? { usercontribs: [{ ns: 4, title: "旧版项目:Example" }, { ns: 5, title: "旧版项目讨论:Example" }] }
                        : { pages: [] },
                });
            };
        },
    });
    try {
        expect(mainTableRows(window)).toEqual([["旧版项目", "1", "1", "0"], ["旧版项目讨论", "1", "1", "0"]]);
    } finally {
        window.close();
    }
});

test("旧版 libStandardMessages 缓存下跨站查询回退到 libLocalizedNamespaces", async () => {
    const { window } = await load(undefined, false, {
        button: "#queryCommonsContributions",
        localNamespaces: { 0: "", 4: "旧版项目", 5: "旧版项目讨论" },
        legacyNamespaces: true,
        foreignApi: class {
            get = () => Promise.resolve({ query: { userinfo: { rights: [] } } });

            post = () => Promise.resolve({ query: { usercontribs: [{ ns: 4, title: "旧版项目:Example" }, { ns: 5, title: "旧版项目讨论:Example" }] } });
        },
    });
    try {
        expect(mainTableRows(window)).toEqual([["旧版项目", "1", "1", "0"], ["旧版项目讨论", "1", "1", "0"]]);
    } finally {
        window.close();
    }
});

test("合并按命名空间编号汇总，保留跨站同名页面，不混算 GitHub 与巡查数据", async () => {
    let localApiOptions;
    const { window } = await load(undefined, false, {
        button: "#queryMergedContributions",
        localNamespaces: { 0: "", 100: "扩展命名空间" },
        configure: (window) => {
            window.mw.Api = class {
                constructor(options) {
                    localApiOptions = options;
                }

                post = (params) => Promise.resolve({
                    query: params.list === "usercontribs"
                        ? { usercontribs: [{ ns: 0, title: "Same", patrolled: "" }, { ns: 100, title: "Extra:A" }] }
                        : { pages: [{ revisions: [{ slots: { main: { content: history({ "U:AnnAngela": { "interface": counts(25, 2, 1) } }) } } }] }] },
                });
            };
        },
        foreignApi: class {
            constructor(_url, options) {
                expect(options).toBe(localApiOptions);
                expect(options.ajax.timeout).toBe(30000);
            }

            get = () => Promise.resolve({ query: { userinfo: { rights: [] } } });

            post = () => Promise.resolve({ query: { usercontribs: [{ ns: 0, title: "Same" }, { ns: 100, title: "Extra:B" }, { ns: 102, title: "Other:A" }] } });
        },
    });
    try {
        const box = window.document.querySelector(".cdx-card");
        expect(box.textContent).toContain("在两站未被删除的编辑共有 5 次");
        expect(box.textContent).toContain("共编辑 5 个不同页面");
        expect(box.textContent).not.toContain("被巡查");
        expect(mainTableRows(window)).toEqual([["blanknamespace", "2", "2", "0"], ["扩展命名空间", "2", "2", "0"], ["102", "1", "1", "0"]]);
        expect(githubTableRows(window)).toEqual([["界面代码", "25", "2", "1"]]);
    } finally {
        window.close();
    }
});

test("合并有一站失败不展示部分统计，并恢复四个按钮", async () => {
    const { window } = await load(undefined, false, {
        button: "#queryMergedContributions",
        afterClick: "[role='alert']",
        foreignApi: class {
            get = () => Promise.reject(new Error("network error"));
        },
    });
    try {
        const box = window.document.querySelector(".cdx-card");
        expect(box.querySelector("[role='alert']").textContent).toContain("无法查询共享站贡献");
        expect(box.querySelector("table")).toBeNull();
        expect(Array.from(box.querySelectorAll("button"), (button) => button.textContent)).toEqual(["中文站", "共享站", "合并", "取消"]);
        box.querySelector("#cancelQueryContributions").click();
        expect(window.document.querySelector(".cdx-card")).toBeNull();
    } finally {
        window.close();
    }
});

test("繁體介面：共享站查詢的載入、權限提示和統計表皆使用繁體", async () => {
    let readStatus;
    const { window } = await load(undefined, true, {
        button: "#queryCommonsContributions",
        onLoading: (window) => {
            expect(window.document.querySelector("[role='status']").textContent).toContain("正在查詢共享站");
        },
        foreignApi: class {
            get = () => Promise.resolve({ query: { userinfo: { rights: [] } } });

            post = () => {
                expect(readStatus()).toContain("共享站沒有 apihighlimits 權限，查詢可能較慢。");
                return Promise.resolve({ query: { usercontribs: [{ ns: 0, title: "Main" }] } });
            };
        },
        configure: (window) => {
            readStatus = () => window.document.querySelector("[role='status']").textContent;
        },
    });
    try {
        expect(window.document.querySelector(".cdx-card").textContent).toContain("該使用者在共享站未被刪除的編輯共有 1 次");
        expect(Array.from(window.document.querySelectorAll("table.sortable th"), (el) => el.textContent)).toEqual(["命名空間", "編輯次數", "不同頁面數量", "建立頁面數量"]);
        expect(window.document.querySelector("#toChartQueryContributions").textContent).toBe("顯示圓餅圖");
    } finally {
        window.close();
    }
});
