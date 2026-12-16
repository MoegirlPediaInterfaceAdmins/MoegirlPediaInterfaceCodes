import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/global/zh/Common.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async (html, initialStorage = {}) => {
    const { window } = new JSDOM(html, {
        url: "https://zh.moegirl.org.cn/wiki/Test",
        runScripts: "outside-only",
    });
    currentWindow = window;
    for (const [key, value] of Object.entries(initialStorage)) {
        window.localStorage.setItem(key, value);
    }
    const $ = jQueryFactory(window);
    const notifications = [];
    window.setInterval = vi.fn(() => 1);
    const config = {
        wgUserGroups: ["user"],
        wgServer: "https://zh.moegirl.org.cn",
        wgServerName: "zh.moegirl.org.cn",
        wgScriptPath: "",
        wgPageName: "Test",
        wgMainPageTitle: "Main Page",
        wgAction: "view",
        skin: "vector-2022",
        wgNamespaceNumber: -1,
    };
    Object.assign(window, {
        $,
        wgULS: (hans, hant) => hans ?? hant ?? "",
        mw: {
            config: {
                get: (key) => key === undefined
                    ? config
                    : Array.isArray(key)
                        ? Object.fromEntries(key.map((configKey) => [configKey, config[configKey]]))
                        : config[key],
                set: (key, value) => {
                    config[key] = value;
                },
            },
            loader: {
                using: vi.fn().mockResolvedValue(undefined),
            },
            hook: () => ({ add: vi.fn() }),
            notify: (...args) => notifications.push(args),
            util: {
                wikiUrlencode: (value) => value,
            },
            user: {
                options: {
                    get: () => "0",
                },
            },
        },
    });
    await window.eval(source);
    await new Promise((resolve) => setImmediate(resolve));
    return { window, notifications };
};

test("缺少公告容器时不清空已有已读记录", async () => {
    const { window } = await load("<body></body>", {
        "AnnTools-top-notice-exist-pinnedAnnouncement": JSON.stringify(["https://example.org/a"]),
        "AnnTools-top-notice-exist-voting": JSON.stringify(["https://example.org/b"]),
    });

    expect(window.localStorage.getItem("AnnTools-top-notice-exist-pinnedAnnouncement")).toBe(JSON.stringify(["https://example.org/a"]));
    expect(window.localStorage.getItem("AnnTools-top-notice-exist-voting")).toBe(JSON.stringify(["https://example.org/b"]));
});

test("缺少对应栏目时只更新存在的栏目，其余已读记录保留", async () => {
    const { window } = await load(`
        <body class="skin-vector-2022">
            <div id="content">
                <div id="siteNotice">
                    <div id="topNotice-pinnedAnnouncement"><a href="https://example.org/new">新公告</a></div>
                </div>
            </div>
        </body>
    `, {
        "AnnTools-top-notice-exist-pinnedAnnouncement": JSON.stringify(["https://example.org/old"]),
        "AnnTools-top-notice-exist-voting": JSON.stringify(["https://example.org/keep"]),
    });

    expect(window.localStorage.getItem("AnnTools-top-notice-exist-pinnedAnnouncement")).toBe(JSON.stringify(["https://example.org/new"]));
    expect(window.localStorage.getItem("AnnTools-top-notice-exist-voting")).toBe(JSON.stringify(["https://example.org/keep"]));
    expect(window.localStorage.getItem("AnnTools-top-notice-exist-discussing")).toBeNull();
});
