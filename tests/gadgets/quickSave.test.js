import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/quickSave/Gadget-quickSave.js", import.meta.url), "utf8");
let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async ({ page = 1, revid = 42, latest = 42, header = true } = {}) => {
    const { window } = new JSDOM("", { url: "https://example.org/", runScripts: "outside-only" });
    currentWindow = window;
    const $ = jQueryFactory(window);
    const config = { wgUserGroups: ["sysop"], wgUserName: "Test", wgArticleId: page, wgPageName: "萌娘百科_talk:讨论版/测试", wgRevisionId: 42 };
    const post = vi.fn(({ prop }) => {
        switch (prop) {
            case "sections|revid":
                return { parse: { revid, sections: [{ anchor: "Topic", index: "2" }] } };
            case "wikitext":
                return { parse: { wikitext: { "*": "==Topic==\nBody" } } };
            case "info":
                return { query: { pages: { [page]: { lastrevid: typeof latest === "function" ? latest() : latest } } } };
            case "revisions|templates":
                return { query: { pages: [{
                    templates: (typeof header === "function" ? header() : header) ? [{}] : [],
                    revisions: [{ revid: 100 }],
                }] } };
            default:
                throw new Error(prop);
        }
    });
    const edit = vi.fn().mockResolvedValue({ edit: { result: "Success" } });
    class Widget {
        $element = $("<div>");
        setProgress = vi.fn();
        getData = () => "Topic";
    }
    let dialog;
    Object.assign(window, {
        $,
        wgULS: (zh) => zh,
        libDiscussionUtil: { getDiscussionHeader: () => [], onContentChange: vi.fn() },
        mw: {
            config: { get: (key) => config[key] },
            Api: class {
                post = post;
                postWithToken = edit;
            },
            notify: vi.fn(),
        },
        OO: {
            ui: {
                Widget,
                PanelLayout: Widget,
                FieldLayout: Widget,
                ProgressBarWidget: Widget,
                ProcessDialog: class {},
                Process: class {
                    constructor(promise) {
                        this.result = Promise.resolve(promise);
                    }
                },
                Error: class extends Error {
                    constructor(message, { recoverable = true } = {}) {
                        super(message);
                        this.recoverable = recoverable;
                    }
                },
                WindowManager: class {
                    addWindows = ([instance]) => {
                        dialog = instance;
                        dialog.delayUpdateSize = vi.fn();
                    };
                },
            },
        },
    });
    window.console.error = vi.fn();
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    return { submit: () => dialog.getActionProcess("submit").result, post, edit };
};

test.each([1, 543140])("pins reads and guards source edits on page %i", async (page) => {
    const { submit, post, edit } = await load({ page });
    await submit();
    expect(post.mock.calls[1][0]).toMatchObject({ oldid: 42, section: "2", prop: "wikitext" });
    expect(edit.mock.calls[0][1]).toMatchObject({ section: "new", text: "Body", sectiontitle: "Topic" });
    expect(edit.mock.calls[1][1]).toMatchObject({ pageid: page, section: "2", baserevid: 42, nocreate: true, text: page === 543140 ? "" : expect.stringContaining("{{Saved|") });
});

test("rejects a stale selection before archiving", async () => {
    const { submit, edit } = await load({ revid: 43 });
    await expect(submit()).rejects.toThrow("原页已变化");
    expect(edit).not.toHaveBeenCalled();
});

test("does not edit a changed source or append again on retry", async () => {
    let reads = 0;
    const { submit, edit } = await load({ latest: () => ++reads === 2 ? 43 : 42 });
    await expect(submit()).rejects.toThrow("存档已写入");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(1);
});

test("handles a conflict between the source check and the edit", async () => {
    const { submit, edit } = await load();
    edit.mockResolvedValueOnce({ edit: { result: "Success" } }).mockRejectedValueOnce("editconflict");
    await expect(submit()).rejects.toThrow("存档已写入");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(2);
});

test("an ambiguous append stops before the source edit and blocks retries", async () => {
    const { submit, edit } = await load();
    edit.mockRejectedValueOnce("http");
    await expect(submit()).rejects.toThrow("未能确认存档结果");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(1);
});

test("a non-success edit response does not count as a confirmed archive", async () => {
    const { submit, edit } = await load();
    edit.mockResolvedValueOnce({ edit: { result: "Failure" } });
    await expect(submit()).rejects.toMatchObject({ message: expect.stringContaining("存档编辑被拒绝"), recoverable: false });
    expect(edit).toHaveBeenCalledTimes(1);
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
});

test("does not append when the source changes before the first write", async () => {
    const { submit, edit } = await load({ latest: 43 });
    await expect(submit()).rejects.toThrow("原页已变化");
    expect(edit).not.toHaveBeenCalled();
});

test("read failures can be retried in the dialog", async () => {
    const { submit, post, edit } = await load();
    const originalPost = post.getMockImplementation();
    post.mockImplementationOnce(originalPost).mockRejectedValueOnce("http");
    await expect(submit()).rejects.toMatchObject({ recoverable: true });
    expect(edit).not.toHaveBeenCalled();
    await submit();
    expect(edit).toHaveBeenCalledTimes(2);
});

test("does not append again if the archive header is unconfirmed", async () => {
    const { submit, edit } = await load({ header: false });
    edit.mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockRejectedValueOnce("http");
    await expect(submit()).rejects.toThrow("存档与原页均已更新");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(3);
});

test("checks the header again on a guarded edit conflict", async () => {
    let reads = 0;
    const { submit, edit, post } = await load({ header: () => ++reads > 1 });
    edit.mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockRejectedValueOnce("editconflict");
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ rvprop: "ids", rvlimit: 1 }));
    expect(edit.mock.calls[2][1]).not.toHaveProperty("text");
    expect(edit.mock.calls[2][1]).toMatchObject({ baserevid: 100, nocreate: true, prependtext: "{{Template:讨论版页顶/档案馆}}\n" });
});

test.each(["protectedpage", "assertuserfailed", "spamblacklist", "abusefilter-disallowed", "blocked", "cascadeprotected", "permissiondenied", "badtoken", "ratelimited", "editconflict", "readonly"])("clears the lock on %s but only retries transient failures", async (code) => {
    const { submit, edit } = await load();
    edit.mockRejectedValueOnce(code);
    await expect(submit()).rejects.toMatchObject({ recoverable: ["ratelimited", "editconflict", "readonly"].includes(code) });
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
});
