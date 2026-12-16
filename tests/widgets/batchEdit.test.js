import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/BatchEdit/script.js", import.meta.url), "utf8");
const revision = (revid, parentid, content, user = "Tester") => ({
    query: { pages: [{ revisions: [{ revid, parentid, user, slots: { main: { content } } }] }] },
});
let window;

const loadWidget = async ({ reads, writeError, writeData }) => {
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
    const postWithToken = vi.fn(() => (writeError ? $.Deferred().reject(writeError) : $.Deferred().resolve(writeData)).promise());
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
            notify: vi.fn(),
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
    const waitInterval = vi.fn();
    const runBatch = (intervalInput = "20") => {
        Object.assign(app, {
            ...methods,
            currentAction: "waiting",
            editFrom: "a",
            changeTo: "aa",
            pageList: "First\nSecond",
            intervalInput,
            showHtmlConfirm: () => Promise.resolve(true),
            syncPageListToTable: () => ["First", "Second"],
            waitInterval,
        });
        return app.runBatchEditTask();
    };
    return { run, runBatch, app, waitInterval, post, postWithToken, hasRetryablePages: (outcome) => Reflect.apply(computed.hasRetryablePages, { editRows: [outcome] }, []) };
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

it.each([
    { writeError: "editconflict", reads: [], status: "failed" },
    { writeError: "http", reads: [revision(13, 12, "aa", "Another editor")], status: "uncertain" },
    { writeData: { edit: { result: "Success", nochange: true } }, reads: [], status: "nochange" },
    { writeData: { edit: { result: "Success", newrevid: 13 } }, reads: [], status: "success" },
])("paces the next edit after an attempted write ($status)", async ({ reads, status, ...write }) => {
    const { runBatch, app, waitInterval, postWithToken } = await loadWidget({
        reads: [revision(12, 11, "a"), ...reads, revision(14, 13, "a"), ...reads],
        ...write,
    });
    const { promise: interval, resolve: finishInterval } = Promise.withResolvers();
    const { promise: waiting, resolve: startedWaiting } = Promise.withResolvers();
    waitInterval.mockImplementation(() => {
        startedWaiting();
        return interval;
    });
    const batch = runBatch();
    await Promise.race([waiting, batch]);
    try {
        await setImmediate();
        expect(app.editRows[0].status).toBe(status);
        expect(postWithToken).toHaveBeenCalledTimes(1);
    } finally {
        finishInterval();
        await batch;
    }
    expect(waitInterval).toHaveBeenCalledExactlyOnceWith(20000);
    expect(postWithToken.mock.calls.map(([, payload]) => payload.title)).toEqual(["First", "Second"]);
});

it.each([revision(12, 11, "b"), "http"])("does not pace an item skipped before writing", async (read) => {
    const { runBatch, app, waitInterval, postWithToken } = await loadWidget({
        reads: [read, revision(14, 13, "a")],
        writeError: "editconflict",
    });
    app.useRetry = false;
    await runBatch();
    expect(waitInterval).not.toHaveBeenCalled();
    expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({ title: "Second" }));
});

it("can stop during the interval after a successful write", async () => {
    const { runBatch, app, waitInterval, postWithToken } = await loadWidget({
        reads: [revision(12, 11, "a"), revision(14, 13, "a")],
        writeData: { edit: { result: "Success", newrevid: 13 } },
    });
    waitInterval.mockImplementation(() => new Promise((resolve) => {
        app.waitResolver = resolve;
        app.stopTask();
    }));
    await runBatch();
    expect(waitInterval).toHaveBeenCalledExactlyOnceWith(20000);
    expect(postWithToken).toHaveBeenCalledTimes(1);
});
