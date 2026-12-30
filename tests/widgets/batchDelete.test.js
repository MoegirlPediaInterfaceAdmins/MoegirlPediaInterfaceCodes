import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/BatchDelete/script.js", import.meta.url), "utf8");
const page = (...titles) => ({ query: { allpages: titles.map((title) => ({ title })) } });
const cursor = { "continue": "-||", apcontinue: "A/2" };
let window;

const loadWidget = async (userGroups = ["sysop"]) => {
    ({ window } = new JSDOM('<div id="mw-content-text"></div>', { runScripts: "outside-only" }));
    const $ = jQueryFactory(window);
    const post = vi.fn().mockResolvedValueOnce({ query: { allmessages: [{ content: "* Other" }] } });
    const postWithToken = vi.fn(() => $.Deferred().reject("http").promise());
    const createMwApp = vi.fn(() => ({ component: () => {}, mount: () => {} }));
    Object.assign(window, {
        $,
        wgULS: (hans) => hans,
        mw: {
            Api: class {
                post = post;
                postWithToken = postWithToken;
            },
            config: { get: (name) => ({ wgPageName: "MediaWiki:BatchDelete", wgUserGroups: userGroups, wgUserName: "Alice" })[name] },
            loader: {
                getState: () => "ready",
                using: (_modules, ready) => ready((name) => name === "vue" ? { createMwApp } : {}),
            },
            notify: vi.fn(),
            util: { addCSS: () => {}, getUrl: (title) => title },
        },
    });
    window.eval(source);
    const [[modules, initialize]] = window.RLQ;
    expect(modules).toContain("ext.gadget.site-lib");
    await initialize();
    const { data, methods } = createMwApp.mock.calls[0][0];
    const app = { ...data(), ...methods, pagesText: "A/", globalReason: "test", showAlert: vi.fn(), showConfirm: vi.fn().mockResolvedValue(false) };
    post.mockClear();
    return { app, post, postWithToken };
};

afterEach(() => window?.close());

it("collects every continuation before offering a deduplicated list for confirmation", async () => {
    const { app, post, postWithToken } = await loadWidget();
    app.pagesText = "A/\nA/B/";
    app.apfilterredir = "nonredirects";
    post.mockResolvedValueOnce({ ...page(), "continue": cursor })
        .mockResolvedValueOnce({ data: page("A/2", "A/B/3") })
        .mockResolvedValueOnce(page("A/B/3"));
    const pending = app.fetchPrefixPages();
    await app.runBatchTask([{ title: "A/" }]);
    expect(app.showConfirm).not.toHaveBeenCalled();
    await pending;
    expect(post.mock.calls[1][0]).toMatchObject({ ...cursor, apprefix: "A/", apfilterredir: "nonredirects", apnamespace: 0 });
    expect(post.mock.calls[2][0]).not.toHaveProperty("apcontinue");
    expect(app.pagesText).toBe("A/2\nA/B/3");
    await app.runBatchTask(app.pageRows);
    expect(app.showConfirm).toHaveBeenCalledWith(expect.stringContaining("2 个页面。\n\nA/2\nA/B/3"));
    expect(postWithToken).not.toHaveBeenCalled();
    app.showConfirm.mockResolvedValue(true);
    await app.runBatchTask(app.pageRows);
    expect(postWithToken).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(3);
    expect(postWithToken.mock.calls[0][1]).toMatchObject({ action: "delete" });
    expect(postWithToken.mock.calls[0][1]).not.toHaveProperty("baserevid");
});

it.each(["permissiondenied", "repeated cursor", "invalid response"])("does not publish partial results after %s", async (failure) => {
    const { app, post } = await loadWidget();
    post.mockResolvedValueOnce({ ...page("A/1"), "continue": cursor });
    if (failure === "permissiondenied") {
        post.mockRejectedValue(failure);
    } else {
        post.mockResolvedValueOnce(failure === "repeated cursor" ? { ...page(), "continue": cursor } : {});
    }
    await app.fetchPrefixPages();
    expect(post).toHaveBeenCalledTimes(2);
    expect(app.showAlert).toHaveBeenCalledOnce();
    expect(app.pagesText).toBe("A/");
    expect(app.isFetchingPrefix).toBe(false);
});

it("backs off at most twice on transient query failures", async () => {
    const { app, post } = await loadWidget();
    const timer = vi.spyOn(window, "setTimeout").mockImplementation((run) => run());
    post.mockRejectedValueOnce("maxlag").mockRejectedValue("ratelimited");
    await app.fetchPrefixPages();
    expect(post).toHaveBeenCalledTimes(3);
    expect(timer.mock.calls.map(([, delay]) => delay)).toEqual([5000, 10000]);
    expect(app.showAlert).toHaveBeenCalledOnce();
});

it("does not truncate a prefix match that exceeds the page limit", async () => {
    const { app, post, postWithToken } = await loadWidget();
    for (let batch = 0; batch < 4; batch++) {
        post.mockResolvedValueOnce({
            ...page(...Array.from({ length: 500 }, (_, index) => `A/${batch * 500 + index}`)),
            "continue": { ...cursor, apcontinue: `A/${(batch + 1) * 500}` },
        });
    }
    post.mockResolvedValueOnce(page("A/2000"));
    await app.fetchPrefixPages();
    expect(app.pagesText).toBe("A/");
    expect(app.showAlert).toHaveBeenCalledWith(expect.stringContaining("匹配页面超过 2000 个"));
    expect(postWithToken).not.toHaveBeenCalled();
});

it("limits query batches even when continuations return no pages", async () => {
    const { app, post } = await loadWidget();
    for (let batch = 0; batch < 50; batch++) {
        post.mockResolvedValueOnce({ ...page(), "continue": { ...cursor, apcontinue: `A/${batch}` } });
    }
    await app.fetchPrefixPages();
    expect(post).toHaveBeenCalledTimes(50);
    expect(app.pagesText).toBe("A/");
    expect(app.showAlert).toHaveBeenCalledWith(expect.stringContaining("查询超过 50 批"));
});

it("captures revisions before confirmation, including normalized titles and redirect pages", async () => {
    const { app, post, postWithToken } = await loadWidget(["patroller"]);
    const rows = ["foo_bar", "Redirect", "Missing"].map((title) => ({ title }));
    post.mockResolvedValueOnce({
        query: {
            normalized: [{ from: "foo_bar", to: "Foo bar" }],
            pages: [
                { title: "Foo bar", lastrevid: 42 },
                { title: "Redirect", redirect: true, lastrevid: 43 },
                { title: "Missing", missing: true },
            ],
        },
    });
    app.showConfirm.mockImplementation(() => {
        expect(post).toHaveBeenCalledWith({
            action: "query",
            prop: "info",
            titles: "foo_bar|Redirect|Missing",
            formatversion: "2",
        });
        expect(postWithToken).not.toHaveBeenCalled();
        return Promise.resolve(true);
    });
    postWithToken.mockImplementationOnce(() => window.$.Deferred().reject("editconflict").promise())
        .mockImplementationOnce(() => window.$.Deferred().resolve({ edit: { result: "Success", newrevid: 44 } }).promise());
    await app.runBatchTask(rows);
    expect(postWithToken).toHaveBeenCalledTimes(2);
    expect(postWithToken).toHaveBeenNthCalledWith(1, "csrf", expect.objectContaining({ action: "edit", title: "foo_bar", baserevid: 42, nocreate: true }));
    expect(postWithToken).toHaveBeenNthCalledWith(2, "csrf", expect.objectContaining({ action: "edit", title: "Redirect", baserevid: 43, nocreate: true }));
    expect(rows.map(({ status }) => status)).toEqual(["failed", "success", "failed"]);
    expect(rows[0].message).toContain("editconflict");
});

it("captures the revision of a non-NFC title when the API encodes normalized.from", async () => {
    const { app, post, postWithToken } = await loadWidget(["patroller"]);
    const title = "か\u3099";
    const rows = [{ title }];
    post.mockResolvedValueOnce({
        query: {
            normalized: [{ from: "%E3%81%8B%E3%82%99", fromencoded: true, to: "が" }],
            pages: [{ title: "が", lastrevid: 42 }],
        },
    });
    app.showConfirm.mockResolvedValue(true);
    postWithToken.mockImplementationOnce(() => window.$.Deferred().resolve({ edit: { result: "Success", newrevid: 43 } }).promise());
    await app.runBatchTask(rows);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ prop: "info", titles: title }));
    expect(postWithToken).toHaveBeenCalledOnce();
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({ action: "edit", title, baserevid: 42, nocreate: true }));
    expect(rows[0].status).toBe("success");
});

it("protects self-deletion and does not recreate a page deleted after confirmation", async () => {
    const { app, post, postWithToken } = await loadWidget(["autoconfirmed"]);
    const rows = ["User:Alice/Test", "User:Alice/Missing", "User:Bob/Test"].map((title) => ({ title }));
    post.mockResolvedValueOnce({
        query: {
            pages: [{ title: "User:Alice/Test", lastrevid: 42 }, { title: "User:Alice/Missing", missing: true }],
        },
    });
    app.showConfirm.mockResolvedValue(true);
    postWithToken.mockImplementationOnce(() => window.$.Deferred().reject("missingtitle").promise());
    await app.runBatchTask(rows);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ prop: "info", titles: "User:Alice/Test|User:Alice/Missing" }));
    expect(postWithToken).toHaveBeenCalledOnce();
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
        action: "edit",
        title: "User:Alice/Test",
        baserevid: 42,
        nocreate: true,
        text: expect.stringContaining("{{ns2d}}"),
    }));
    expect(rows.map(({ status }) => status)).toEqual(["failed", "failed", "ignored"]);
});

it("does not submit edits if the revision lookup fails", async () => {
    const { app, post, postWithToken } = await loadWidget(["patroller"]);
    post.mockRejectedValueOnce("http");
    await app.runBatchTask([{ title: "Sample" }]);
    expect(app.showAlert).toHaveBeenCalledOnce();
    expect(app.showConfirm).not.toHaveBeenCalled();
    expect(postWithToken).not.toHaveBeenCalled();
    expect(app.isRunning).toBe(false);
});
