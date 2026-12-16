import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const noop = () => {};
const source = "== Target ==\nOriginal discussion.\n";
const stale = "页面已更新，请刷新后重新选择讨论串。";

const loadDialog = async (name, group, { revid = 41, index = "2", sectionSource = source } = {}) => {
    let dialog;
    const config = {
        wgUserGroups: [group],
        wgPageName: "萌娘百科_talk:讨论版/测试",
        wgRevisionId: 41,
        wgCurRevisionId: 41,
        wgArticleId: 7,
        wgUserName: "Editor",
    };
    const post = vi.fn(({ action }) => Promise.resolve(action === "parse"
        ? { parse: { revid, sections: [{ anchor: "Target", index }] } }
        : { query: { pages: [{ pageid: 7, revisions: [{ revid: 41, slots: { main: { content: sectionSource } } }] }] } }));
    const postWithToken = vi.fn(() => Promise.resolve({ edit: { result: "Success" } }));
    const notify = vi.fn();
    const $ = (arg) => typeof arg === "function" ? arg() : { append: noop, appendTo: noop };
    $.when = (promise) => ({ promise: () => promise });
    class Widget {}
    class WindowManager {
        addWindows = ([window]) => {
            dialog = window;
        };
    }

    runInNewContext(await readFile(new URL(`../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8"), {
        $,
        OO: {
            ui: {
                ...Object.fromEntries([
                    "PanelLayout",
                    "Widget",
                    "RadioSelectWidget",
                    "RadioOptionWidget",
                    "NumberInputWidget",
                    "MultilineTextInputWidget",
                    "TextInputWidget",
                ].map((name) => [name, Widget])),
                ProcessDialog: class { close = noop; },
                Process: class { constructor(promise) { this.result = promise; } },
                Error,
                WindowManager,
            },
        },
        mw: {
            Api: class { post = post; postWithToken = postWithToken; },
            config: { get: (key) => config[key] },
            notify,
        },
        window: { libDiscussionUtil: { getDiscussionHeader: () => [], onContentChange: noop } },
        wgULS: (simplified) => simplified,
        console: { error: vi.fn() },
        setTimeout: vi.fn(),
    });
    Object.defineProperties(dialog, {
        sectionTitle: { value: "Target" },
        status: { value: "r" },
        statusLabel: { value: "Resolved" },
        precomment: { value: "" },
        archiveOffset: { value: 3 },
        comment: { value: "" },
    });
    return { submit: () => dialog.getActionProcess("submit").result, post, postWithToken, notify };
};

describe.each([
    ["MarkAsResolved", "patroller"],
    ["MarkAsResolved-restricted", "goodeditor"],
])("%s", (name, group) => {
    it("reads and edits the selected section at the same base revision", async () => {
        const { submit, post, postWithToken, notify } = await loadDialog(name, group);
        await submit();
        expect(post).toHaveBeenNthCalledWith(1, expect.objectContaining({ action: "parse", prop: "revid|sections" }));
        expect(post).toHaveBeenNthCalledWith(2, expect.objectContaining({ action: "query", revids: 41, rvsection: "2" }));
        expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({
            pageid: 7,
            section: "2",
            baserevid: 41,
            text: expect.stringContaining(`${source}\n\n{{MarkAsResolved|`),
        }));
        expect(postWithToken.mock.calls[0][1]).not.toHaveProperty("appendtext");
        expect(notify).toHaveBeenCalledOnce();
    });

    it("does not write when the same anchor now refers to a different thread", async () => {
        const { submit, post, postWithToken, notify } = await loadDialog(name, group, { revid: 42, index: "1" });
        await expect(submit()).rejects.toThrow(stale);
        expect(post).toHaveBeenCalledOnce();
        expect(postWithToken).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });

    it("does not write without the section source", async () => {
        const { submit, postWithToken } = await loadDialog(name, group, { sectionSource: null });
        await expect(submit()).rejects.toThrow(stale);
        expect(postWithToken).not.toHaveBeenCalled();
    });

    it("does not retry against a moved section after a save conflict", async () => {
        const { submit, postWithToken, notify } = await loadDialog(name, group);
        postWithToken.mockRejectedValueOnce("editconflict");
        await expect(submit()).rejects.toThrow(stale);
        expect(postWithToken).toHaveBeenCalledOnce();
        expect(notify).not.toHaveBeenCalled();
    });
});
