import jQuery from "jquery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HC } from "#packages/HotCat/src/config/hotcat.ts";
import { initialize } from "#packages/HotCat/src/core/initialize.ts";
import { state } from "#packages/HotCat/src/runtime.ts";
import { CategoryEditor } from "#packages/HotCat/src/ui/editor.ts";
import { checkMultiInput, makeActive, multiSubmit, setMultiInput, showDab } from "#packages/HotCat/src/ui/multi.ts";
import { createCommitForm, setup } from "#packages/HotCat/src/ui/setup.ts";
import { hydrateNamedControls, resetSite } from "./helpers/site.ts";

const setupPage = (): CategoryEditor[] => {
    document.body.innerHTML = "<div id=\"catlinks\"><div id=\"mw-normal-catlinks\"><a href=\"/wiki/Category:X\">X</a><span><a href=\"/wiki/Category:Foo\">Foo</a></span><span><a href=\"/wiki/Category:Bar\">Bar</a></span></div></div>";
    state.pageText = "text\n[[Category:Foo]]\n[[Category:Bar]]";
    setup();
    return state.editors.filter((editor) => !editor.isAddCategory);
};

beforeEach(() => {
    resetSite();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(jQuery, "getJSON").mockImplementation(((_url: string, data: unknown, callback?: unknown) => {
        const cb = typeof data === "function" ? data : callback;
        if (typeof cb === "function") {
            (cb as (json: unknown) => void)({ query: { converted: [] } });
        }
        return {};
    }) as unknown as typeof jQuery.getJSON);
});

describe("setMultiInput / checkMultiInput", () => {
    it("创建保存按钮并替换占位 span", () => {
        setupPage();
        setMultiInput();
        expect(state.commitButton).not.toBeNull();
        expect(state.commitButton?.value).toBe(HC.messages.commit);
        expect(state.multiSpan?.parentNode).toBeNull();
        // 重复调用不会重复创建
        const first = state.commitButton;
        setMultiInput();
        expect(state.commitButton).toBe(first);
    });

    it("有改动才启用", () => {
        const [foo] = setupPage();
        setMultiInput();
        checkMultiInput();
        expect(state.commitButton?.disabled).toBe(true);
        foo.state = CategoryEditor.CHANGED;
        checkMultiInput();
        expect(state.commitButton?.disabled).toBe(false);
    });

    it("上传页不创建保存按钮", () => {
        setupPage();
        state.onUpload = true;
        setMultiInput();
        expect(state.commitButton).toBeNull();
    });
});

describe("makeActive", () => {
    it("激活一个编辑器会停用其它", () => {
        const [foo, bar] = setupPage();
        state.noSuggestions = true;
        foo.display(new MouseEvent("click"));
        bar.display(new MouseEvent("click"));
        makeActive(foo);
        expect(foo.is_active).toBe(true);
        expect(bar.is_active).toBe(false);
        makeActive(bar);
        expect(bar.is_active).toBe(true);
        expect(foo.is_active).toBe(false);
    });

    it("输入被外部改写时重置 lastInput 并收起列表", () => {
        const [foo] = setupPage();
        state.noSuggestions = true;
        foo.display(new MouseEvent("click"));
        foo.text.value = "Changed|key";
        foo.showsList = true;
        const spy = vi.spyOn(foo, "displayList");
        makeActive(foo);
        expect(foo.lastInput).toBe("Changed");
        expect(foo.currentKey).toBe("key");
        expect(foo.showsList).toBe(false);
        expect(spy).not.toHaveBeenCalled();
    });

    it("输入未变且列表已展开时重新定位列表", () => {
        const [foo] = setupPage();
        state.noSuggestions = true;
        foo.display(new MouseEvent("click"));
        foo.showsList = true;
        const spy = vi.spyOn(foo, "displayList");
        makeActive(foo);
        expect(spy).toHaveBeenCalled();
    });
});

describe("showDab", () => {
    it("用候选列表填充下拉并清空 dab", () => {
        const [foo] = setupPage();
        state.noSuggestions = false;
        vi.spyOn(jQuery, "ajax").mockImplementation(() => ({}) as unknown as JQuery.jqXHR);
        foo.display(new MouseEvent("click"));
        foo.dab = ["A", "B"];
        showDab(foo);
        expect(foo.dab).toBeNull();
        expect(foo.list?.options.length).toBe(2);
        expect(foo.list?.options[0].text).toBe("A");
    });
});

describe("multiSubmit", () => {
    it("没有待解析编辑器时直接进入保存流程", async () => {
        setupPage();
        createCommitForm();
        const form = state.commitForm as unknown as HTMLFormElement;
        hydrateNamedControls(form);
        (form.hcCommit as HTMLInputElement).click = vi.fn();
        const pageJson = {
            query: {
                pages: { 1: { revisions: [{ slots: { main: { "*": "text\n[[Category:Foo]]\n[[Category:Bar]]" } }, revid: 100 }] } },
                general: { time: "2026-10-19T00:00:00Z" },
                tokens: { csrftoken: "tok" },
            },
        };
        vi.spyOn(jQuery, "getJSON").mockReturnValue(Promise.resolve(pageJson) as unknown as JQuery.jqXHR);

        multiSubmit();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect((form.hcCommit as HTMLInputElement).click).toHaveBeenCalled();
    });
});

describe("多分类保存按钮", () => {
    afterEach(() => {
        Reflect.deleteProperty(window, "hotcat_autocommit");
        Reflect.deleteProperty(window, "hotcat_no_autocommit");
        Reflect.deleteProperty(window, "JSconfig");
        HC.messages.using = "——[[Help:HotCat小工具|HotCat]]";
    });

    it.each([
        { description: "默认预览差异", enabled: undefined, noAutoCommit: false, token: "tok", conflicted: false, missing: false, action: "wpDiff" },
        { description: "显式关闭仍预览差异", enabled: false, noAutoCommit: false, token: "tok", conflicted: false, missing: false, action: "wpDiff" },
        { description: "开启后直接保存全部改动", enabled: true, noAutoCommit: false, token: "tok", conflicted: false, missing: false, action: "wpSave" },
        { description: "禁止自动保存时不绕过差异确认", enabled: true, noAutoCommit: true, token: "tok", conflicted: false, missing: false, action: "wpDiff" },
        { description: "缺少令牌时仍预览差异", enabled: true, noAutoCommit: false, token: undefined, conflicted: false, missing: false, action: "wpDiff" },
        { description: "与自己的编辑冲突时仍预览差异", enabled: true, noAutoCommit: false, token: "tok", conflicted: true, missing: false, action: "wpDiff" },
        { description: "分类处理失败时仍预览差异", enabled: true, noAutoCommit: false, token: "tok", conflicted: false, missing: true, action: "wpDiff" },
    ])("$description", async ({ enabled, noAutoCommit, token, conflicted, missing, action }) => {
        window.JSconfig = { keys: { HotCatChangeTag: "HotCat" } };
        window.hotcat_no_autocommit = noAutoCommit;
        if (enabled !== undefined) {
            window.hotcat_autocommit = enabled;
        }
        initialize();
        const [foo, bar] = setupPage();
        createCommitForm();
        const form = state.commitForm as unknown as HTMLFormElement;
        hydrateNamedControls(form);
        // 截获真实提交事件，验证 POST 字段（不访问站点）。
        const submissions: FormData[] = [];
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            submissions.push(new FormData(form));
        });

        state.noSuggestions = true;
        state.multiSpan!.querySelector("a")!.click();
        foo.normalLinks.querySelector("a")!.click();
        bar.normalLinks.querySelectorAll("a")[1].click();
        bar.text.value = "Baz";
        bar.ok.click();
        expect(state.commitButton?.disabled).toBe(false);
        expect(submissions).toHaveLength(0);

        vi.spyOn(jQuery, "getJSON").mockReturnValue(Promise.resolve({
            query: {
                pages: {
                    1: {
                        lastrevid: conflicted ? 101 : 100,
                        revisions: [
                            {
                                slots: { main: { "*": missing ? "text\n[[Category:Bar]]" : "text\n[[Category:Foo]]\n[[Category:Bar]]" } },
                                revid: 100,
                                timestamp: "2026-10-18T00:00:00Z",
                            },
                            ...conflicted ? [{ revid: 101, user: "Alice" }] : [],
                        ],
                    },
                },
                general: { time: "2026-10-19T00:00:00Z" },
                tokens: { csrftoken: token },
            },
        }) as unknown as JQuery.jqXHR);

        state.commitButton!.click();
        await vi.waitFor(() => {
            expect(submissions).toHaveLength(1);
        });
        const [submission] = submissions;
        expect(submission.get(action)).toBe(action);
        expect(submission.has(action === "wpSave" ? "wpDiff" : "wpSave")).toBe(false);
        expect(submission.get("wpTextbox1")).toBe("text\n[[Category:Baz]]");
        expect(submission.get("wpSummary")).toContain("Baz");
        expect(submission.get("wpStarttime")).toBe("20261019000000");
        expect(submission.get("wpEdittime")).toBe("20261018000000");
        if (action === "wpSave") {
            expect(submission.get("wpEditToken")).toBe("tok");
            expect(submission.get("wpChangeTags")).toBe("HotCat,Automation tool");
            expect(submission.get("wpSummary")).toBe("-[[Category:Foo]]; ±[[Category:Bar]]→[[Category:Baz]]");
        } else {
            expect(submission.get("wpChangeTags")).toBe("");
            expect(submission.get("wpAutoSummary")).toBe("HotCat");
        }
        if (conflicted) {
            expect(submission.get("oldid")).toBe("100");
        }
    });
});

describe("单分类删除保存", () => {
    it.each([
        { enabled: undefined, delNeedsDiff: true, ctrlKey: false, action: "wpDiff" },
        { enabled: undefined, delNeedsDiff: false, ctrlKey: false, action: "wpSave" },
        { enabled: true, delNeedsDiff: true, ctrlKey: false, action: "wpSave" },
        { enabled: false, delNeedsDiff: false, ctrlKey: false, action: "wpDiff" },
        { enabled: true, delNeedsDiff: false, ctrlKey: true, action: "wpDiff" },
    ])("统一配置 $enabled、删除差异 $delNeedsDiff、Ctrl $ctrlKey → $action", async ({ enabled, delNeedsDiff, ctrlKey, action }) => {
        HC.autocommit = enabled;
        HC.no_autocommit = false;
        HC.del_needs_diff = delNeedsDiff;
        const [foo] = setupPage();
        createCommitForm();
        const form = state.commitForm as unknown as HTMLFormElement;
        hydrateNamedControls(form);
        const submissions: FormData[] = [];
        form.addEventListener("submit", (event) => {
            event.preventDefault();
            submissions.push(new FormData(form));
        });
        vi.spyOn(jQuery, "getJSON").mockReturnValue(Promise.resolve({
            query: {
                pages: { 1: { lastrevid: 100, revisions: [{ slots: { main: { "*": "text\n[[Category:Foo]]\n[[Category:Bar]]" } }, revid: 100 }] } },
                general: { time: "2026-10-19T00:00:00Z" },
                tokens: { csrftoken: "tok" },
            },
        }) as unknown as JQuery.jqXHR);
        foo.normalLinks.querySelector("a")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey }));
        await vi.waitFor(() => {
            expect(submissions).toHaveLength(1);
        });
        expect(submissions[0].get(action)).toBe(action);
        expect(submissions[0].get("wpTextbox1")).toBe("text\n[[Category:Bar]]");
        HC.messages.using = "——[[Help:HotCat小工具|HotCat]]";
        HC.messages.prefix = "";
    });
});
