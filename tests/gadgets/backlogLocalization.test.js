import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import moment from "moment";
import { expect, test, vi } from "vitest";

const backlog = await readFile(new URL("../../src/gadgets/backlog/Gadget-backlog.js", import.meta.url), "utf8");
const siteLib = await readFile(new URL("../../src/gadgets/site-lib/Gadget-site-lib.js", import.meta.url), "utf8");
const languageHelpers = siteLib.slice(0, siteLib.indexOf("window.wgULS = window.wgUVS;") + "window.wgULS = window.wgUVS;".length);

const block = {
    logid: 10,
    action: "block",
    title: "User:编辑者",
    user: "巡查员",
    timestamp: "2025-12-01T00:00:00Z",
    tags: ["原始标签"],
    parsedcomment: "原始摘要",
    params: { duration: "2 hours", expiry: "2025-12-01T02:00:00Z", flags: ["noemail"], sitewide: false, restrictions: { pages: [{ title: "测试条目" }], namespaces: [0], actions: ["edit"] } },
};
const abuse = {
    id: 20,
    filter_id: 12, // eslint-disable-line camelcase -- MediaWiki API 字段。
    filter: "原始过滤器描述",
    action: "edit",
    user: "编辑者",
    result: "blockautopromote,tag",
    timestamp: "2025-12-01T00:00:00Z",
    title: "测试条目",
};
const categoryTitle = "Category:即将删除的页面";

const setup = ({ variant, blocks = [block], abuses = [abuse] }) => {
    const { window } = new JSDOM('<div id="mw-content-text"><div id="__anntools__inject__"></div></div>', { url: "https://zh.moegirl.org.cn/Category:积压工作", runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const fire = vi.fn();
    let ready;
    const requestedCategories = [];
    const config = { wgUserLanguage: "zh", wgUserVariant: variant, wgUserGroups: ["patroller"], wgArticleId: 38120, wgUserName: "测试用户", libLocalizedNamespaces: { 0: "" } };
    const get = ({ cmtitle }) => {
        requestedCategories.push(cmtitle);
        return Promise.resolve({ query: { categorymembers: [{ pageid: 1 }] } });
    };
    Object.assign(window, {
        $: (value) => {
            if (typeof value === "function") {
                ready = value;
                return;
            }
            return $(value);
        },
        console: { error: vi.fn() },
        moment,
        mw: {
            config: { get: (key) => Array.isArray(key) ? Object.fromEntries(key.map((item) => [item, config[item]])) : config[key], exists: () => false },
            user: { getRights: () => Promise.resolve(["deletelogentry"]) },
            hook: () => ({ fire }),
            msg: (key) => key,
            html: { escape: (value) => $("<span>").text(value).html() },
            util: { isIPAddress: () => false, getUrl: (title) => `/${title}` },
            Api: class {
                post = ({ list }) => Promise.resolve(list === "logevents" ? { query: { logevents: blocks } } : abuses === null ? {} : { query: { abuselog: abuses } });
                get = get;
            },
            ForeignApi: class {
                get = get;
            },
        },
    });
    window.eval(languageHelpers);
    window.localStorage.setItem("AnnTools-Backlog-lastBlockLogId", "9");
    window.localStorage.setItem("AnnTools-Backlog-lastAbuseLogId", "19");
    window.eval(backlog);
    return { window, document: window.document, ready, fire, requestedCategories };
};

test.each([
    ["zh-cn", ["封禁日志", "执行者", "时间", "查核", "2小时", "页面：", "阻止用户发送电子邮件", "贡献", "撤销自动确认", "过滤器描述", "详情", "即将删除的页面统计", "1页面"]],
    ["zh-hant", ["封禁日誌", "執行者", "時間", "查核", "2小時", "頁面：", "阻止使用者傳送電子郵件", "貢獻", "撤銷自動確認", "過濾器描述", "詳情", "即將刪除的頁面統計", "1頁面"]],
])("按 %s 渲染封禁、滥用及待删除统计，不转换站点数据和目标标题", async (variant, labels) => {
    const { window, document, ready, fire, requestedCategories } = setup({ variant });
    try {
        await ready();
        const text = document.querySelector("#__anntools__inject__").textContent;
        for (const label of [...labels, "原始标签", "原始摘要", "原始过滤器描述", "测试条目"]) {
            expect(text).toContain(label);
        }
        expect(fire).toHaveBeenCalledTimes(3);
        expect(requestedCategories).toEqual([categoryTitle, categoryTitle]);
        const link = document.querySelector(".pageAwaitingDelection-table a");
        expect(decodeURIComponent(new URL(link.href).pathname.slice(1))).toBe(categoryTitle);
        expect(document.querySelector(".abuselogevents-table tr[data-new-log] > td").title).toBe(
            variant === "zh-hant" ? "上次查看後出現的新的濫用日誌" : "上次查看后出现的新的滥用日志",
        );
    } finally {
        window.close();
    }
});

test("繁体模式下加载提示、空结果、错误提示都跟随用户变体", async () => {
    const { window, document, ready } = setup({ variant: "zh-tw", blocks: [], abuses: null });
    try {
        const result = ready();
        expect(document.querySelector(".Anntools-backlog-section-abuse .Anntools-backlog-placeholder").textContent).toBe("濫用日誌正在等待載入……");
        await result;
        expect(document.querySelector(".Anntools-backlog-section-block .Anntools-backlog-placeholder").textContent).toContain("最近7天內無封禁紀錄");
        expect(document.querySelector(".Anntools-backlog-section-abuse .Anntools-backlog-section-status").textContent).toBe("載入失敗，詳見下方錯誤資訊");
        expect(document.querySelector(".Anntools-backlog-error").textContent).toContain("未能取得濫用日誌資料");
    } finally {
        window.close();
    }
});
