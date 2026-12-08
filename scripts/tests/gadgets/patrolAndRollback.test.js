import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const tick = () => new Promise((resolve) => setImmediate(resolve));

const preparePage = async (html, name, config, options = {}) => {
    const { window } = new JSDOM(html, { url: "https://example.test/wiki", runScripts: "outside-only" });
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    const hook = $.Callbacks("memory");
    const post = vi.fn(() => Promise.resolve({}));
    const postWithToken = vi.fn(options.patrol || (() => Promise.resolve({})));
    const prompt = vi.fn(() => Promise.resolve(null));
    Object.assign(window, {
        $,
        mw: {
            config: {
                get: (key, fallback) => config[key] ?? fallback,
                set: (key, value) => typeof key === "object" ? Object.assign(config, key) : Reflect.set(config, key, value),
            },
            Api: class {
                post = post;
                postWithToken = postWithToken;
            },
            hook: () => hook,
        },
        wgULS: (zh) => zh,
        oouiDialog: { prompt },
        setInterval: vi.fn(() => 1),
    });
    window.eval(await readFile(new URL(`../../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8"));
    await vi.waitFor(() => expect(hook.has()).toBe(true));
    return { $, hook, post, postWithToken, prompt };
};

test("rollback prepares its links once and only posts after a confirmed prompt", async () => {
    const { $, hook, post, prompt } = await preparePage(
        '<body class="ns-special"><main><span class="mw-rollback-link" id="rollback"><a href="/w/index.php?title=Page&from=Editor&token=FAKE">回退</a></span><span class="mw-rollback-link" id="limit"><a href="/w/index.php?title=Page&from=Editor&token=FAKE">回退10次</a></span></main></body>',
        "rollback-summary",
        { wgUserGroups: ["sysop"], wgUserName: "Tester" },
    );
    const $link = $("#rollback a");
    expect($link.attr("href")).toBeUndefined();
    expect($("#limit").text()).toBe("[超过10次的编辑]");
    expect($("img")).toHaveLength(0);
    hook.fire($("main"));
    const $late = $('<span class="mw-rollback-link"><a href="/w/index.php?title=New&from=Editor&token=FAKE">回退</a></span>').appendTo("main").children();
    hook.fire($late);
    hook.fire($late);
    expect($late.attr("href")).toBeUndefined();
    expect($late.children("sup")).toHaveLength(1);
    $link.children("sup").trigger("click");
    expect(prompt).not.toHaveBeenCalled();
    $link.trigger("click");
    await tick();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();

    prompt.mockResolvedValueOnce("test summary");
    $link.trigger("click");
    await tick();
    expect(post).toHaveBeenCalledExactlyOnceWith({
        action: "rollback",
        assertuser: "Tester",
        title: "Page",
        user: "Editor",
        summary: "test summary //Rollback",
        token: "FAKE",
        format: "json",
    });
    expect($("#rollback").text()).toContain("成功");
});

test("patrol marks grouped, new and refreshed revisions correctly without duplicate actions", async () => {
    let finish;
    const { $, hook, postWithToken } = await preparePage(
        '<main><ul><li id="old"><abbr class="unpatrolled" title="change">!</abbr><a href="/w/index.php?title=Page&diff=42">差异</a></li><li id="new" data-mw-revid="77"><abbr class="unpatrolled">!</abbr></li></ul><table><tbody><tr id="group"><td><abbr class="unpatrolled">!</abbr></td></tr><tr data-mw-revid="44"><td><abbr class="unpatrolled">!</abbr></td></tr></tbody></table></main>',
        "patrolPlus",
        { wgCanonicalSpecialPageName: "Watchlist", wgUserName: "Tester" },
        { patrol: () => new Promise((resolve) => { finish = resolve; }) },
    );
    hook.fire($("main"));
    hook.fire($("main"));
    expect($(".patrolLink")).toHaveLength(3);
    expect($("#group .patrolLink")).toHaveLength(0);
    expect($("#old .patrolLink").text()).toBe("[!]");
    expect($("#old abbr").attr("title")).toBe("change");
    expect(postWithToken).not.toHaveBeenCalled();

    $("#old abbr").trigger("click");
    $("#new .patrolLink").trigger("click");
    expect(postWithToken).toHaveBeenCalledExactlyOnceWith("patrol", {
        action: "patrol",
        assertuser: "Tester",
        format: "json",
        revid: 42,
    });
    expect($("body").hasClass("patrolPlusRunning")).toBe(true);
    finish({});
    await tick();
    expect($("#old").text()).toContain("标记成功");

    $("#new .patrolLink").trigger("click");
    expect(postWithToken.mock.calls[1][1].revid).toBe(77);
    finish({});
    await tick();

    const $late = $('<li data-mw-revid="88"><abbr class="unpatrolled">!</abbr></li>').appendTo("ul").children();
    hook.fire($late);
    hook.fire($late);
    expect($(".patrolLink")).toHaveLength(4);
    $late.trigger("click");
    expect(postWithToken.mock.calls[2][1].revid).toBe(88);
    finish({});
    await tick();
    expect($("body").hasClass("patrolPlusRunning")).toBe(false);
});

test("patrol prefers the current row revision when a gadget rewrites the diff link", async () => {
    const { $, hook, postWithToken } = await preparePage(
        '<main><ul><li data-mw-revid="42"><abbr class="unpatrolled">!</abbr><a id="diff" href="/w/index.php?title=Page&diff=42">差异</a></li></ul></main>',
        "patrolPlus",
        { wgCanonicalSpecialPageName: "Watchlist", wgUserName: "Tester" },
    );
    hook.fire($("main"));
    $("#diff").attr("href", "/w/index.php?title=Page&diff=99");
    $(".patrolLink").trigger("click");
    expect(postWithToken).toHaveBeenCalledExactlyOnceWith("patrol", {
        action: "patrol",
        assertuser: "Tester",
        format: "json",
        revid: 42,
    });
    await tick();
});
