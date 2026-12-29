import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { bundleEntry } from "#scripts/buildJs/entries.js";

class DialogError extends Error {
    constructor(message, { recoverable = true } = {}) {
        super(message);
        this.recoverable = recoverable;
    }
}

const noop = () => {};
const source = "== Target ==\nOriginal discussion.\n";
const stale = "页面已更新，请刷新后重新选择讨论串。";

const bundles = new Map();
const loadDialog = async (name, group, { revid = 41, index = "2", sectionSource = source } = {}) => {
    let dialog;
    let contentChange;
    let clickButton;
    let serverRevision = revid;
    const config = {
        wgUserGroups: [group],
        wgPageName: "萌娘百科_talk:讨论版/测试",
        wgRevisionId: 41,
        wgCurRevisionId: 41,
        wgArticleId: 7,
        wgUserName: "Editor",
    };
    const post = vi.fn(({ action, rvprop, rvslots }) => Promise.resolve(action === "parse"
        ? { parse: { revid: serverRevision, sections: [{ anchor: "Target", index }] } }
        : { query: { pages: [{ pageid: 7, revisions: [{ revid: serverRevision, slots: rvprop?.split("|").includes("content") && rvslots === "main" ? { main: { content: sectionSource } } : {} }] }] } }));
    const postWithToken = vi.fn((token, { action }) => token === "csrf" && action === "edit"
        ? Promise.resolve({ edit: { result: "Success" } })
        : Promise.reject(new Error("Expected a CSRF edit request")));
    const notify = vi.fn();
    const button = {
        attr: () => button,
        prop: () => button,
        addClass: () => button,
        text: () => button,
        on: (_, handler) => { clickButton = handler; },
    };
    const $ = (arg) => typeof arg === "function" ? arg() : arg === "<a>" ? button : { append: noop, appendTo: noop };
    const insertionPoint = { after: () => insertionPoint };
    const header = {
        find: () => ({ first: () => insertionPoint }),
    };
    $.when = (promise) => ({ promise: () => promise });
    class Widget {
        constructor(options) {
            this.options = options;
            this.data = options?.data;
            this.value = options?.value ?? "";
        }
        getLabel() { return this.options.label; }
        getValue() { return this.value; }
        setValue(value) { this.value = value; }
        selectItemByData(data) { this.selected = this.options.items.find((item) => item.getData() === data); }
        findSelectedItem() { return this.selected; }
        setData(value) { this.data = value; }
        getData() { return this.data; }
        $element = { text: noop };
    }
    class WindowManager {
        addWindows = ([window]) => {
            dialog = window;
        };
        openWindow = noop;
    }

    if (!bundles.has(name)) {
        bundles.set(name, await bundleEntry(path.join("src", "gadgets", name, `Gadget-${name}.js`)));
    }
    runInNewContext(bundles.get(name), {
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
                ProcessDialog: class { close = noop; isVisible = () => false; },
                Process: class { constructor(promise) { this.result = promise; } },
                Error: DialogError,
                WindowManager,
            },
        },
        mw: {
            Api: class { post = post; postWithToken = postWithToken; },
            config: { get: (key) => config[key] },
            notify,
        },
        window: { libDiscussionUtil: {
            getDiscussionHeader: () => [{ self: header, sectionTitle: "Target" }],
            onContentChange: (handler) => { contentChange = handler; },
        } },
        wgULS: (simplified) => simplified,
        console: { error: vi.fn() },
        setTimeout: vi.fn(),
    });
    if (!dialog) {
        return {};
    }
    dialog.statusRadioSelect.selectItemByData("r");
    clickButton();
    return {
        dialog,
        submit: () => dialog.getActionProcess("submit").result,
        updateContent: (revision) => {
            serverRevision = config.wgRevisionId = config.wgCurRevisionId = revision;
            contentChange();
        },
        openDialog: () => clickButton(),
        post,
        postWithToken,
        notify,
    };
};

describe.each([
    ["MarkAsResolved", "patroller"],
    ["MarkAsResolved-restricted", "goodeditor"],
])("%s", (name, group) => {
    const restricted = name.endsWith("-restricted");
    it("keeps group permissions and status choices separate", async () => {
        const { dialog } = await loadDialog(name, restricted ? "honoredmaintainer" : "sysop");
        expect(dialog.constructor.statusList.map(([key]) => key)).toEqual(restricted ? [..."rpwn"] : [..."rpaswdn"]);
        expect(dialog.constructor.archiveOffsetsFromStatus).toEqual(restricted ? { r: 3, p: 3, w: 3, n: 10 } : { r: 3, p: 3, a: 3, s: 10, w: 3, d: 3, n: 10, c: 10 });
        expect(dialog.archiveOffsetNumberInput.options).toMatchObject({ min: 1, max: restricted ? 10 : 30 });
        expect(await loadDialog(name, restricted ? "patroller" : "goodeditor")).toEqual({});
    });

    it("submits the selected status, archive interval and both comments", async () => {
        const { dialog, submit, postWithToken } = await loadDialog(name, group);
        dialog.statusRadioSelect.selectItemByData("p");
        dialog.archiveOffsetNumberInput.setValue("7");
        dialog.precommentMultilineTextInput.setValue("补充");
        dialog.commentTextInput.setValue("答复");
        await submit();
        expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({
            summary: "标记讨论串「/* Target */」状态为【问题已答复】",
            text: `${source}\n:补充——~~~~\n\n{{MarkAsResolved|time={{subst:#timel:Ymd}}|status=p|archive-offset=7|comment=答复|sign=~~~~}}`,
        }));
    });

    it("reads and edits the selected section at the same base revision", async () => {
        const { submit, post, postWithToken, notify } = await loadDialog(name, group);
        await submit();
        expect(post).toHaveBeenNthCalledWith(1, expect.objectContaining({ action: "parse", prop: "revid|sections" }));
        expect(post).toHaveBeenNthCalledWith(2, expect.objectContaining({ action: "query", revids: 41, rvsection: "2", rvprop: "ids|content", rvslots: "main" }), { timeout: 15_000 });
        expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({
            action: "edit",
            pageid: 7,
            section: "2",
            baserevid: 41,
            text: `${source}\n\n{{MarkAsResolved|time={{subst:#timel:Ymd}}|status=r|archive-offset=3|comment=|sign=~~~~}}`,
        }));
        expect(postWithToken.mock.calls[0][1]).not.toHaveProperty("appendtext");
        if (restricted) {
            expect(postWithToken.mock.calls[0][1].watchlist).toBe("nochange");
        } else {
            expect(postWithToken.mock.calls[0][1]).not.toHaveProperty("watchlist");
        }
        expect(notify).toHaveBeenCalledOnce();
    });

    it("marks a discussion after DiscussionTools updates the displayed revision", async () => {
        const repliedSource = `${source}:New reply.\n`;
        const { submit, updateContent, openDialog, post, postWithToken } = await loadDialog(name, group, { sectionSource: repliedSource });
        updateContent(42);
        openDialog();
        await submit();
        expect(post).toHaveBeenNthCalledWith(2, expect.objectContaining({ action: "query", revids: 42, rvsection: "2" }), { timeout: 15_000 });
        expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({ action: "edit", baserevid: 42, section: "2", text: `${repliedSource}\n\n{{MarkAsResolved|time={{subst:#timel:Ymd}}|status=r|archive-offset=3|comment=|sign=~~~~}}` }));
    });

    it("keeps an already opened dialog bound to its original revision", async () => {
        const { submit, updateContent, postWithToken } = await loadDialog(name, group);
        updateContent(42);
        await expect(submit()).rejects.toThrow(stale);
        expect(postWithToken).not.toHaveBeenCalled();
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

    it("does not write when the revision read times out", async () => {
        const { submit, post, postWithToken, notify } = await loadDialog(name, group);
        post.mockResolvedValueOnce({ parse: { revid: 41, sections: [{ anchor: "Target", index: "2" }] } });
        post.mockRejectedValueOnce("http");
        await expect(submit()).rejects.toThrow("无法连接服务器，请稍后重试。");
        expect(postWithToken).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });

    it.each([
        "editconflict",
        { code: "editconflict" },
        { code: "nosuchsection" },
    ])("does not retry when the edit fails with %j", async (failure) => {
        const { submit, postWithToken, notify } = await loadDialog(name, group);
        postWithToken.mockRejectedValueOnce(failure);
        const submission = submit();
        await expect(submission).rejects.toThrow(stale);
        await expect(submission).rejects.toHaveProperty("recoverable", false);
        expect(postWithToken).toHaveBeenCalledOnce();
        expect(notify).not.toHaveBeenCalled();
    });
});
