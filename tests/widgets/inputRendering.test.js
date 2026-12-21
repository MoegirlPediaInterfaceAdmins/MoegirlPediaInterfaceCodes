import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const mount = async (name, html, extra = {}) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://zh.moegirl.org.cn/" }));
    const $ = jQueryFactory(window);
    $.client = { profile: () => ({ name: "chrome", versionNumber: 100 }) };
    Object.assign(window, { $, wgULS: (hans) => hans, mw: { hook: () => ({ add: (run) => run() }) }, ...extra });
    const usesLibPlayer = source.includes("ext.gadget.libIframePlayer");
    const playerHelper = usesLibPlayer ? loadIframePlayer(window) : null;
    window.eval(source);
    const entry = window.RLQ?.[0];
    await (Array.isArray(entry) ? entry[1] : entry)?.();
    await new Promise((resolve) => $(resolve));
    if (usesLibPlayer) {
        await setImmediate();
        playerHelper.latestObserver().triggerAll(true);
    }
    return $;
};

it("AppleMusic creates matched track links and isolates invalid storefronts", async () => {
    const $ = await mount("AppleMusic", `
        <div class="appleMusic" data-area="unknown" data-id="1"></div>
        <div class="appleMusic" data-area="jp" data-id="2" data-song="3" data-title="One &amp; Two"></div>
    `);
    expect($("iframe")).toHaveLength(1);
    expect($("iframe").attr("src")).toBe("https://embed.music.apple.com/jp/album/2?i=3&theme=auto");
    expect($("a.external").attr("href")).toBe("https://music.apple.com/jp/album/2?i=3");
    expect($(".appleMusic").last().attr("title")).toBe("One & Two - Apple Music");
});

it("Choose uses exact IDs for both initial copies and rerolls", async () => {
    const $ = await mount("Choose", `
        <div class="mgp-choose" data-choose-id='Series "A"'><b class="mgp-choose-option">First</b></div>
        <div class="mgp-choose-copy-result" data-choose-id='Series "A"'></div>
        <div class="mgp-choose-copy-result" data-choose-id="B">Second</div>
        <button class="mgp-choose-reroll" data-choose-id='Series "A"'></button>
    `);
    expect($(".mgp-choose-copy-result b").text()).toBe("First");
    $(".mgp-choose b").text("Again");
    $("button")[0].click();
    expect($(".mgp-choose-copy-result b").text()).toBe("Again");
    expect($(".mgp-choose-copy-result").last().text()).toBe("Second");
});

it("Mask and Wglogo keep shared file names intact in CSS", async () => {
    const url = "//storage.moegirl.org.cn/moegirl/commons/a/ab/A (1).png";
    const logo = await mount("Wglogo", `
        <div id="wglogo" data-background-image="${url}" data-background-position="2px -4px"></div>
        <div id="p-logo"><a class="mw-wiki-logo"></a></div>
    `);
    expect(logo("a")[0].style.backgroundImage).toContain("https://storage.moegirl.org.cn/moegirl/commons/a/ab/A%20(1).png");
    expect(logo("a")[0].style.backgroundPosition).toBe("2px -4px");
    window.close();
    const mask = await mount("Mask", `
        <div id="mw-content-text"><div id="item"></div><span class="applyMask" data-target="#item" data-url="${url}"></span></div>
    `);
    expect(mask("#item")[0].style.maskImage).toContain("https://storage.moegirl.org.cn/moegirl/commons/a/ab/A%20(1).png");
});

it("Heading retains decoded text and labels beginning with an inline link", async () => {
    const $ = await mount("Heading", '<div id="heading"></div><div class="heading">A &amp; B（描述）</div><div class="heading"><a>Title</a></div>');
    expect($("#toccontent li").toArray().map((row) => row.textContent)).toEqual(["A & B", "Title"]);
});

it("LrcPlayer supports relative audio paths and displays text metadata", async () => {
    const $ = await mount("LrcPlayer", '<div class="lrcPlayer" data-audiosrc="/demo.ogg" data-title="One &amp; Two"></div>');
    expect($("audio")[0].src).toBe("https://zh.moegirl.org.cn/demo.ogg");
    expect($(".title").text()).toBe("One & Two");
});

it("BAChar renders multiple cache misses using the refreshed character data", async () => {
    const character = { MaxHP1: 100, MaxHP100: 200, Rate: 1 };
    const post = vi.fn().mockResolvedValue({ parse: { wikitext: { "*": JSON.stringify({ A: character, B: character }) } } });
    const $ = await mount("BAChar", ["A", "B"].map((id) => `
        <div class="bachar-container" data-ba-name="${id}"><div class="bachar-stats-MaxHP"><span class="bachar-stats-value"></span></div></div>
    `).join(""), {
        mw: { Api: class { post = post; }, loader: { using: vi.fn() }, util: { addCSS: vi.fn() } },
        LocalObjectStorage: class {
            getItem = (key) => key === "data" ? {} : Date.now();
            setItem = vi.fn();
        },
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect($(".bachar-stats-value").toArray().map((row) => row.textContent)).toEqual(["100", "100"]);
});

it("BilibiliUP isolates incomplete entries and uses the collector timestamp", async () => {
    // eslint-disable-next-line camelcase -- API field name
    const row = { code: 0, time: "2026-02-02", data: { follower: 12345, face_url: "//i.example.org/a.jpg" } };
    const response = { query: { code: 0, status: "ok", users: { mid: { 10: row } } } };
    const $ = await mount("BilibiliUP", `
        <span class="bilibiliUP" data-id="n/a"></span>
        <span class="bilibiliUP" data-id="10" data-type="follower" data-decimal-length="101"></span>
        <span class="bilibiliUP" data-id="10" data-only-time="1"></span>
        <span class="bilibiliUP" data-id="10" data-type="face_url"></span>
        <span class="bilibiliUP" data-id="11" data-type="name"></span>
    `, {
        fetch: vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue(response) }),
        mw: { config: { get: () => 0 } },
        wgUVS: (text) => text,
        moment: (time) => ({ format: () => time }),
    });
    expect($(".bilibiliUP")[1].innerText).toBe("1.23万");
    expect($(".bilibiliUP")[2].innerText).toBe("2026-02-02");
    expect($("img")[0].src).toBe("https://i.example.org/a.jpg");
    expect($(".bilibiliUP").last().text()).toContain("请求数据出错");
});

it("Echart keeps timeline and media configuration while using canvas tooltips", async () => {
    const setOption = vi.fn();
    const config = { baseOption: { tooltip: { show: true } }, options: [{ tooltip: [{ trigger: "axis" }] }], media: [{ option: { tooltip: {} } }] };
    const injectVerifiedScript = vi.fn().mockResolvedValue(undefined);
    const loadFirst = vi.fn((urls, load) => load(urls[0]));
    await mount("Echart", `<div class="echart-app"><div class="echart-data">${JSON.stringify(config)}</div><div class="echart-main"></div></div>`, {
        echarts: { init: () => ({ setOption }) },
        libCachedCode: { injectVerifiedScript, loadFirst },
    });
    expect(injectVerifiedScript).toHaveBeenCalledWith(
        "https://unpkg.byted-static.com/echarts/6.1.0/dist/echarts.min.js",
        "sha256-tmslrrTfhOMxmdwhaUAU0zbSIsvZ3rDlp8FL1qoND9A=",
        15000,
        { revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 },
    );
    expect(setOption).toHaveBeenCalledWith({
        baseOption: { tooltip: { show: true, renderMode: "richText" } },
        options: [{ tooltip: [{ trigger: "axis", renderMode: "richText" }] }],
        media: [{ option: { tooltip: { renderMode: "richText" } } }],
    });
});

it("Echart retains ordinary links, nested series and data-view controls with text labels", async () => {
    const setOption = vi.fn();
    const config = {
        title: { text: "图表标题", link: "/图表说明", sublink: "https://example.org/ref" },
        baseOption: { series: [{ type: "treemap", data: [{ name: "A", children: [{ name: "B", value: 3, link: "#details" }] }] }] },
        options: [{ series: [{ data: [{ name: "C", value: 2, link: "file:///manual.pdf" }] }] }],
        media: [{ option: { toolbox: [{ feature: { dataView: { readOnly: true, title: "A & B", lang: ["数值 < 10", "关闭", "刷新"] } } }] } }],
    };
    const injectVerifiedScript = vi.fn()
        .mockRejectedValueOnce(new Error("CDN unavailable for fetch"))
        .mockImplementationOnce(() => {
            window.document.querySelector(".echart-data").textContent = JSON.stringify(config);
            return Promise.resolve();
        });
    const loadFirst = vi.fn(async ([primary, fallback], load) => {
        try {
            return await load(primary);
        } catch {
            return load(fallback);
        }
    });
    await mount("Echart", "<div class='echart-app' data-debug='true'><div class='echart-data'></div><div class='echart-main'></div></div>", {
        echarts: { init: () => ({ setOption }) },
        libCachedCode: { injectVerifiedScript, loadFirst },
    });
    const options = { revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 };
    expect(injectVerifiedScript).toHaveBeenCalledTimes(2);
    expect(injectVerifiedScript).toHaveBeenNthCalledWith(1, "https://unpkg.byted-static.com/echarts/6.1.0/dist/echarts.js", "sha256-yBI02W5GZFKiTk1VCzprJ0BYTAc1cYuaWfdeQ/8u4E0=", 15000, options);
    expect(injectVerifiedScript).toHaveBeenNthCalledWith(2, "https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.js", "sha256-yBI02W5GZFKiTk1VCzprJ0BYTAc1cYuaWfdeQ/8u4E0=", 15000, options);
    expect(setOption).toHaveBeenCalledOnce();
    const actual = setOption.mock.calls[0][0];
    expect(actual.title).toEqual({
        text: "图表标题",
        link: new URL("/图表说明", window.document.baseURI).href,
        sublink: "https://example.org/ref",
    });
    expect(actual.baseOption.series[0].data[0].children[0]).toEqual({
        name: "B",
        value: 3,
        link: new URL("#details", window.document.baseURI).href,
    });
    expect(actual.options[0].series[0].data[0]).toEqual({ name: "C", value: 2, link: "" });
    expect(actual.media[0].option.toolbox[0].feature.dataView).toEqual({
        readOnly: true,
        title: "A &amp; B",
        lang: ["数值 &lt; 10", "关闭", "刷新"],
    });
});

const mountBatchUndelete = async (post, postWithToken, constructApi = vi.fn()) => {
    const createMwApp = vi.fn(() => ({ component: vi.fn(), mount: vi.fn() }));
    const modules = { vue: { createMwApp }, "@wikimedia/codex": {} };
    await mount("BatchUndelete", '<div id="mw-content-text"></div>', {
        wgULS: (hans) => hans,
        mw: {
            config: { get: (key) => ({ wgPageName: "MediaWiki:BatchUndelete", wgUserGroups: ["sysop"] })[key] },
            util: { addCSS: vi.fn(), getUrl: (page) => page },
            Api: class {
                post = post;
                postWithToken = postWithToken;
                constructor(options) {
                    constructApi(options);
                }
            },
            loader: {
                getState: (name) => modules[name] ? "ready" : null,
                using: (_, done) => done((name) => modules[name]),
            },
        },
    });
    const { methods } = createMwApp.mock.calls[0][0];
    return methods;
};

it("BatchUndelete only restores the latest version if a target is available", async () => {
    let newest = "";
    const post = vi.fn(() => ({ query: { pages: [{ deletedrevisions: newest ? [{ timestamp: newest }] : [] }] } }));
    const postWithToken = vi.fn(() => window.$.Deferred().resolve({ undelete: { revisions: 1 } }));
    const methods = await mountBatchUndelete(post, postWithToken);
    const app = { ...methods, restoreLatestOnly: true };
    expect((await app.executeSinglePage("Sample", "test")).ok).toBe(false);
    expect(postWithToken).not.toHaveBeenCalled();
    newest = "2026-05-01T00:00:00Z";
    await app.executeSinglePage("Sample", "test");
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({ action: "undelete", timestamps: newest }));
});

const restore = async (content, revid = 42, failure, readError) => {
    const post = vi.fn(({ prop }) => {
        if (prop === "deletedrevisions") {
            return { query: { pages: [{ deletedrevisions: [{ revid: 42, timestamp: "2026-05-01T00:00:00Z" }] }] } };
        }
        if (prop === "revisions") {
            if (readError) {
                return Promise.reject(readError);
            }
            return { query: { pages: [{ revisions: [{ revid, slots: { main: { contentmodel: "wikitext", content } } }] }] } };
        }
        return { query: {} };
    });
    const postWithToken = vi.fn((_, { action }) => {
        const deferred = window.$.Deferred();
        if (action === "undelete") {
            return deferred.resolve({ undelete: { revisions: 2 } });
        }
        return failure ? deferred.reject(failure) : deferred.resolve({ edit: { result: "Success", newrevid: 43 } });
    });
    const constructApi = vi.fn();
    const methods = await mountBatchUndelete(post, postWithToken, constructApi);
    const app = { ...methods, autoUndoDeleteTag: true, restoreLatestOnly: false };
    const result = await app.executeSinglePage("Sample", "test", "nochange");
    expect(result.ok).toBe(true);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ prop: "revisions", rvlimit: 1 }));
    return { post, postWithToken, constructApi, message: result.message };
};

it.each([
    ["{{即将删除|1=理由|user=User}}修正后正文", "修正后正文"],
    ["{{样板:即将删除}}正文", "正文"],
    ["{{樣板:即將刪除}}正文", "正文"],
    ["\n<noinclude>{{模板:即將刪除|[[理由]]}}</noinclude>\n新正文\n", "\n\n新正文\n"],
])("BatchUndelete preserves other edits in %s", async (content, text) => {
    const { postWithToken, message } = await restore(content);
    expect(message).toContain("已自动移除");
    const edit = postWithToken.mock.calls[1][1];
    expect(edit).toMatchObject({ action: "edit", baserevid: 42, nocreate: true, text, watchlist: "nochange" });
    expect(edit).not.toHaveProperty("undo");
    expect(edit).not.toHaveProperty("undoafter");
});

it.each([
    ["{{即将删除示例}}正文", 42],
    ["{{即将删除}}正文", 44],
    ["{{即将删除}}", 42],
    ["{{即将删除|{{模板}}}}正文", 42],
    ["<nowiki>{{即将删除}}</nowiki>正文", 42],
    ["<noinclude>{{即将删除}}其他内容</noinclude>正文", 42],
    ["{{即将删除}}{{即将删除}}正文", 42],
])("BatchUndelete skips unsafe or unrelated content: %s", async (content, revid) => {
    const { postWithToken, message } = await restore(content, revid);
    expect(postWithToken).toHaveBeenCalledTimes(1);
    if (!content.includes("示例")) {
        expect(message).toContain("手动检查");
    }
});

it("BatchUndelete reports cleanup conflicts without retrying restoration", async () => {
    const { postWithToken, message } = await restore("{{即将删除}}正文", 42, "editconflict");
    expect(message).toContain("editconflict");
    expect(postWithToken).toHaveBeenCalledTimes(2);
});

it("BatchUndelete only queries cleanup once after a read error", async () => {
    const { post, postWithToken, constructApi, message } = await restore("", 42, null, "http");
    expect(post.mock.calls.filter(([params]) => params.prop === "revisions" && params.rvlimit === 1)).toHaveLength(1);
    expect(postWithToken).toHaveBeenCalledTimes(1);
    expect(constructApi).toHaveBeenLastCalledWith({ ajax: { timeout: 15000 } });
    expect(message).toContain("请手动检查挂删状态");
});

it("BatchUndelete reports an unconfirmed write without retrying the edit", async () => {
    const { postWithToken, message } = await restore("{{即将删除}}正文", 42, "http");
    expect(message).toContain("未能确认挂删清理结果");
    expect(postWithToken).toHaveBeenCalledTimes(2);
});

it("QQVerify reports an invalid record date and restores the input after checking", async () => {
    const get = vi.fn().mockResolvedValueOnce({ query: { users: [{ name: "Sample" }] } })
        .mockResolvedValueOnce({ query: { pages: [{ revisions: [{ user: "Sample", slots: { main: { content: "unknown#unknown" } } }] }] } });
    const $ = await mount("QQVerify", '<div id="QQVerify"></div><div id="QQVerifyPanel"></div>', {
        mw: {
            config: { get: (key) => ({ wgUserName: "Staff", wgUserGroups: ["sysop"] })[key] },
            loader: { using: vi.fn() },
            Api: class { get = get; },
        },
    });
    $(".qqverify-link").trigger("click");
    const input = $(".qqverify-admin input").val("12-ABCDEFGHJKMNPQRS");
    $(".qqverify-admin button").trigger("click");
    expect(input.prop("readOnly")).toBe(true);
    await vi.waitFor(() => expect(input.prop("readOnly")).toBe(false));
    expect($(".qqverify-verdict").text()).toContain("生成时间无效");
});
