import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/BatchEdit/script.js", import.meta.url), "utf8");
const revision = (revid, parentid, content, user = "Tester") => ({
    query: { pages: [{ revisions: [{ revid, parentid, user, slots: { main: { content } } }] }] },
});
let window;

const loadWidget = async ({ reads, writeError }) => {
    ({ window } = new JSDOM('<div id="mw-content-text"></div>', { runScripts: "outside-only" }));
    const $ = jQueryFactory(window);
    const post = vi.fn();
    for (const read of reads) {
        if (read === "http") {
            post.mockRejectedValueOnce(read);
        } else {
            post.mockResolvedValueOnce(read);
        }
    }
    const postWithToken = vi.fn(() => $.Deferred().reject(writeError).promise());
    const mount = vi.fn();
    const createMwApp = vi.fn(() => ({ component: () => {}, mount }));
    const codex = Object.fromEntries(["Button", "Checkbox", "Dialog", "Field", "Select", "TextArea", "TextInput"].map((name) => [`Cdx${name}`, {}]));
    Object.assign(window, {
        $,
        wgULS: (hans) => hans,
        mw: {
            Api: class {
                post = post;
                postWithToken = postWithToken;
            },
            config: { get: (name) => ({ wgPageName: "MediaWiki:BatchEdit", wgUserName: "Tester", wgUserGroups: ["confirmed"] })[name] },
            loader: {
                getState: () => "ready",
                load: () => {},
                using: (_modules, ready) => ready((name) => name === "vue" ? { createMwApp } : codex),
            },
            util: { addCSS: () => {}, getUrl: (title) => title },
        },
    });
    window.eval(source);
    const [[modules, initialize]] = window.RLQ;
    expect(modules).toContain("ext.gadget.site-lib");
    await initialize();
    expect(mount).toHaveBeenCalledOnce();
    const { data, methods, computed } = createMwApp.mock.calls[0][0];
    const app = { ...data(), useRetry: true, retryTimes: 2 };
    const run = () => Reflect.apply(methods.executeSingleEdit, app, [{ title: "Test" }, "a", "aa", "", "nochange"]);
    return { run, post, postWithToken, hasRetryablePages: (outcome) => Reflect.apply(computed.hasRetryablePages, { editRows: [outcome] }, []) };
};

afterEach(() => window?.close());

it("binds a BatchEdit write to its source revision and reports edit conflicts", async () => {
    const { run, post, postWithToken } = await loadWidget({ reads: ["http", revision(12, 11, "a")], writeError: "editconflict" });
    expect(await run()).toMatchObject({ status: "failed", message: "编辑冲突，请核对页面的最新修订。" });
    expect(post).toHaveBeenCalledTimes(2);
    expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({ baserevid: 12, text: "aa" }));
});

it("reconciles a lost write response without repeating the replacement", async () => {
    const { run, post, postWithToken } = await loadWidget({ reads: [revision(12, 11, "a"), revision(13, 12, "aa")], writeError: "http" });
    expect(await run()).toMatchObject({ status: "success", newrevid: 13 });
    expect(post).toHaveBeenCalledTimes(2);
    expect(postWithToken).toHaveBeenCalledTimes(1);
});

it("leaves an unconfirmed write out of the failed-page retry queue", async () => {
    const { run, postWithToken, hasRetryablePages } = await loadWidget({ reads: [revision(12, 11, "a"), revision(13, 12, "aa", "Another editor")], writeError: "http" });
    const outcome = await run();
    expect(outcome).toMatchObject({ status: "uncertain" });
    expect(hasRetryablePages(outcome)).toBe(false);
    expect(postWithToken).toHaveBeenCalledTimes(1);
});
