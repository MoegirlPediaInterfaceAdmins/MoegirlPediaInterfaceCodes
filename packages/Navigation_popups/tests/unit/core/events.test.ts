// 事件流域镜像测试：setupTooltips 委托（容器链/#toc/.nopopups）、
// mouseOverWikiLink2 悬停主流程（修饰键/removeTitles/静止检测延迟/弹窗装配）、
// simplePopups 简版渲染与 popupPreviewButton、mouseOut/posCheckerHook 隐藏流、
// killPopup、checkPopupPosition/runStopPopupTimer、htmlout 两个注册缝与
// registerAbortAll 下载中止缝。行为基准 = legacy actions.ts + mouseout.ts
// （commit 02c8dec）。事件域自持状态跨用例泄漏，逐用例 vi.resetModules 取
// fresh 模块图（title.test.ts 同款手法）。
/* eslint-disable @typescript-eslint/no-deprecated -- killPopup/快捷键衔接用例读写 document.onkeypress，
   这是快捷键特性的上游契约面（src/core/shortcutkeys.ts 同款豁免） */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installMw } from "#packages/Navigation_popups/tests/helpers/mockMw.ts";
import { buildTitleWikiFixtures, TITLEBASE } from "#packages/Navigation_popups/tests/helpers/wikiFixtures.ts";
import type * as EventsNs from "#packages/Navigation_popups/src/core/events.ts";
import type * as OptionsNs from "#packages/Navigation_popups/src/core/options.ts";
import type * as QueriesNs from "#packages/Navigation_popups/src/api/queries.ts";
import type * as TitleNs from "#packages/Navigation_popups/src/title/title.ts";
import type * as NamespacesNs from "#packages/Navigation_popups/src/title/namespaces.ts";
import type * as PopupNs from "#packages/Navigation_popups/src/core/popup.ts";
import type * as HtmloutNs from "#packages/Navigation_popups/src/core/htmlout.ts";
import type * as StringsNs from "#packages/Navigation_popups/src/core/strings.ts";

// 预览分派段落位后，nonsimplePopupContent 会真实调用 queries 域的
// loadAPIPreview。本文件只锁事件流域行为，网络层在此整体打桩（分派走向与参数
// 由 tests/unit/preview/dispatch.test.ts 覆盖），避免真实 XHR 触网与 pending
// 记账串扰事件域断言
const loadAPIPreviewMock = vi.hoisted(() => vi.fn());
vi.mock("#packages/Navigation_popups/src/api/queries.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof QueriesNs>();
    return { ...actual, loadAPIPreview: loadAPIPreviewMock };
});

type Events = typeof EventsNs;
type Options = typeof OptionsNs;
type Title = typeof TitleNs;
type Namespaces = typeof NamespacesNs;
type Popup = typeof PopupNs;
type Htmlout = typeof HtmloutNs;
type Strings = typeof StringsNs;

interface Fresh {
    events: Events;
    options: Options;
    title: Title;
    namespaces: Namespaces;
    popup: Popup;
    htmlout: Htmlout;
    strings: Strings;
}

// fresh 模块图 + mw/选项/wiki 基址装配（每用例调用）
const fresh = async (): Promise<Fresh> => {
    vi.resetModules();
    loadAPIPreviewMock.mockReset();
    const events = await import("#packages/Navigation_popups/src/core/events.ts");
    const options = await import("#packages/Navigation_popups/src/core/options.ts");
    const title = await import("#packages/Navigation_popups/src/title/title.ts");
    const namespaces = await import("#packages/Navigation_popups/src/title/namespaces.ts");
    const popup = await import("#packages/Navigation_popups/src/core/popup.ts");
    const htmlout = await import("#packages/Navigation_popups/src/core/htmlout.ts");
    const strings = await import("#packages/Navigation_popups/src/core/strings.ts");
    const installed = installMw();
    buildTitleWikiFixtures(installed.mw, title.wiki, namespaces);
    options.setOptions();
    htmlout.registerPositionChecker(null);
    htmlout.registerTooltipScanner(null);
    return { events, options, title, namespaces, popup, htmlout, strings };
};

// window.popupXxx 覆盖登记（afterEach 统一回滚，防跨用例经覆盖链泄漏）
let windowOptionKeys: string[] = [];
const setWindowOption = (name: string, value: unknown): void => {
    (window as unknown as Record<string, unknown>)[name] = value;
    windowOptionKeys.push(name);
};

const stubGeometry = (el: HTMLElement, width: number, height: number): void => {
    Reflect.defineProperty(el, "offsetWidth", { value: width, configurable: true });
    Reflect.defineProperty(el, "offsetHeight", { value: height, configurable: true });
};

const stubClientWidth = (width: number): void => {
    Reflect.defineProperty(document.body, "clientWidth", { value: width, configurable: true });
};

const wikiAnchor = (title: string): HTMLAnchorElement => {
    const a = document.createElement("a");
    a.href = `${TITLEBASE}${title}`;
    return a;
};

// 默认宿主：#content（popupOnlyArticleLinks=true 时的容器链落点之一）
const contentHost = (): HTMLElement => {
    const content = document.createElement("div");
    content.id = "content";
    document.body.append(content);
    return content;
};

const mouseEvent = (type: string, props: Record<string, unknown> = {}): MouseEvent => {
    const init = { clientX: 0, clientY: 0, bubbles: true, cancelable: true, ...props } as MouseEventInit;
    return new MouseEvent(type, init);
};

// 悬停到弹窗可见的最短路径：tracker 落点静止 + 两拍 250ms 轮询（popupDelay 0.5s）
const hoverToShow = (mod: Fresh, a: HTMLAnchorElement, x = 30, y = 40): void => {
    mod.popup.Navpopup.tracker.setPosition(x, y);
    a.dispatchEvent(mouseEvent("mouseover"));
    vi.advanceTimersByTime(500);
};

beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
    windowOptionKeys = [];
});

afterEach(async () => {
    (await import("#packages/Navigation_popups/src/core/events.ts")).setupTooltips(undefined, true);
    for (const key of windowOptionKeys) {
        Reflect.deleteProperty(window, key);
    }
    Reflect.deleteProperty(document.body, "clientWidth");
    document.onkeypress = null;
    Reflect.deleteProperty(document, "oldPopupOnkeypress");
    document.onmousemove = null;
    document.onmouseup = null;
    vi.clearAllTimers();
    vi.useRealTimers();
});

describe("setupTooltips 绑定与容器链", () => {
    it("默认容器内链接响应冒泡事件，外部链接和原有处理器不受影响", async () => {
        const mod = await fresh();
        const content = contentHost();
        const inside = wikiAnchor("Foo");
        inside.title = "原生提示";
        const span = document.createElement("span");
        inside.append(span);
        content.append(inside);
        const outside = wikiAnchor("Bar");
        document.body.append(outside);

        const documentListeners = vi.spyOn(document, "addEventListener");
        mod.events.setupTooltips();
        mod.events.setupTooltips(content);
        expect(documentListeners.mock.calls.filter(([type]) => ["mouseover", "mouseout", "mousedown"].includes(type))
            .map(([type]) => type).sort()).toEqual(["mousedown", "mouseout", "mouseover"]);
        expect(inside.onmouseover).toBeNull();
        expect(inside.onmouseout).toBeNull();
        expect(inside.onmousedown).toBeNull();

        outside.dispatchEvent(mouseEvent("mouseover"));
        expect(outside.navpopup).toBeUndefined();
        span.dispatchEvent(mouseEvent("mouseover"));
        expect(inside.navpopup?.parentAnchor).toBe(inside);
        span.dispatchEvent(mouseEvent("mouseout", { relatedTarget: inside }));
        expect(inside.title).toBe("");
        expect(mod.events.eventsState.current.link).toBe(inside);
        inside.dispatchEvent(mouseEvent("mouseout", { relatedTarget: outside }));
        expect(inside.title).toBe("原生提示");
        documentListeners.mockRestore();
    });

    it("显式 root 支持后插入的链接，移除委托后不再响应", async () => {
        const mod = await fresh();
        const root = document.createElement("div");
        document.body.append(root);
        mod.events.setupTooltips(root);
        const later = wikiAnchor("Bar");
        root.append(later);
        later.dispatchEvent(mouseEvent("mouseover"));
        expect(later.navpopup).toBeDefined();
        mod.events.setupTooltips(undefined, true);

        const disabled = wikiAnchor("NoPopupAfterDisable");
        root.append(disabled);
        mod.events.setupTooltips(root); // 普通内容刷新不能重新启用手动关闭的弹窗。
        disabled.dispatchEvent(mouseEvent("mouseover"));
        expect(disabled.navpopup).toBeUndefined();
    });

    it("全页委托也不接管未注册的子弹窗链接", async () => {
        const mod = await fresh();
        setWindowOption("popupOnlyArticleLinks", false);
        setWindowOption("popupSubpopups", false);
        mod.events.setupTooltips();

        const popup = document.createElement("div");
        popup.className = "navpopup";
        const slot = document.createElement("div");
        const inside = wikiAnchor("Nested");
        popup.append(slot);
        slot.append(inside);
        document.body.append(popup);
        inside.dispatchEvent(mouseEvent("mouseover"));
        expect(inside.navpopup).toBeUndefined();
    });

    it("容器替换后，新内容继续响应鼠标事件", async () => {
        const mod = await fresh();
        const old = contentHost();
        mod.events.setupTooltips();
        old.remove();
        const freshContent = contentHost();
        const link = wikiAnchor("Replacement");
        freshContent.append(link);
        link.dispatchEvent(mouseEvent("mouseover"));
        expect(link.navpopup).toBeDefined();
    });

    it("等待正文替换期间的 document 回落不会固化", async () => {
        const mod = await fresh();
        const content = contentHost();
        mod.events.setupTooltips();
        content.remove();
        const interim = wikiAnchor("Interim");
        document.body.append(interim);
        interim.dispatchEvent(mouseEvent("mouseover"));
        const replacement = contentHost();
        const inside = wikiAnchor("Inside");
        const outside = wikiAnchor("Outside");
        replacement.append(inside);
        document.body.append(outside);
        outside.dispatchEvent(mouseEvent("mouseover"));
        inside.dispatchEvent(mouseEvent("mouseover"));
        expect(outside.navpopup).toBeUndefined();
        expect(inside.navpopup).toBeDefined();
    });

    it("显式禁用后，延迟初始化也不能重新启用", async () => {
        const mod = await fresh();
        const root = contentHost();
        const hook = vi.spyOn(document, "addEventListener");
        mod.events.setupTooltips(undefined, true);
        mod.events.setupTooltips();
        mod.events.setupTooltips(root);
        const link = wikiAnchor("Foo");
        root.append(link);
        link.dispatchEvent(mouseEvent("mouseover"));
        expect(link.navpopup).toBeUndefined();
        expect(hook.mock.calls.filter(([type]) => type === "mouseover")).toHaveLength(0);
        hook.mockRestore();
    });

    it("注销子树同时阻止默认范围与嵌套范围接管，并还原标题", async () => {
        const mod = await fresh();
        const content = contentHost();
        const root = document.createElement("div");
        const nested = document.createElement("div");
        const hovered = wikiAnchor("Hovered");
        const sibling = wikiAnchor("Sibling");
        hovered.title = "原生提示";
        nested.append(hovered);
        root.append(nested);
        content.append(root, sibling);
        mod.events.setupTooltips();
        mod.events.setupTooltips(root);
        mod.events.setupTooltips(nested);
        sibling.dispatchEvent(mouseEvent("mouseover"));
        hovered.dispatchEvent(mouseEvent("mouseover"));
        expect(hovered.title).toBe("");
        mod.events.setupTooltips(root, true);
        expect(hovered.title).toBe("原生提示");
        const later = wikiAnchor("Later");
        nested.append(later);
        later.dispatchEvent(mouseEvent("mouseover"));
        sibling.dispatchEvent(mouseEvent("mouseover"));
        expect(later.navpopup).toBeUndefined();
        expect(sibling.navpopup).toBeDefined();
        mod.events.setupTooltips(root);
        later.dispatchEvent(mouseEvent("mouseover"));
        expect(later.navpopup).toBeDefined();
    });

    it("支持直接登记锚点并让点击与预览共用该范围", async () => {
        const mod = await fresh();
        contentHost();
        mod.events.setupTooltips();
        const anchor = wikiAnchor("Outside");
        document.body.append(anchor);
        const owner = Object.assign(new mod.popup.Navpopup(), { idNumber: 1, parentAnchor: null, delay: 0 });
        mod.events.setupTooltips(anchor, false, true, { owner });
        anchor.dispatchEvent(mouseEvent("mouseover"));
        expect(anchor.navpopup?.parentPopup).toBe(owner);
        const abort = vi.fn();
        mod.events.registerAbortAll(abort);
        anchor.dispatchEvent(mouseEvent("mousedown"));
        expect(abort).toHaveBeenCalledOnce();
        mod.events.setupTooltips(anchor, true);
        anchor.dispatchEvent(mouseEvent("mousedown"));
        expect(abort).toHaveBeenCalledOnce();

        const inside = wikiAnchor("Inside");
        document.getElementById("content")?.append(inside);
        mod.events.setupTooltips(inside, true);
        inside.dispatchEvent(mouseEvent("mouseover"));
        expect(inside.navpopup).toBeUndefined();
    });

    it("注销只关闭该子树的可见或待显示弹窗，包括移到 body 下的子弹窗", async () => {
        const mod = await fresh();
        const content = contentHost();
        const root = document.createElement("div");
        const inside = wikiAnchor("Inside");
        const waiting = wikiAnchor("Waiting");
        const outside = wikiAnchor("Outside");
        root.append(inside, waiting);
        content.append(root, outside);
        mod.events.setupTooltips();

        hoverToShow(mod, outside);
        hoverToShow(mod, inside);
        const parent = inside.navpopup;
        if (!parent || !outside.navpopup) {
            throw new Error("Expected both previews");
        }
        const childSlot = document.createElement("div");
        const child = wikiAnchor("Child");
        childSlot.append(child);
        parent.mainDiv.append(childSlot);
        mod.events.setupTooltips(childSlot, false, true, { owner: parent });
        hoverToShow(mod, child);
        expect(parent.isVisible()).toBe(true);
        expect(child.navpopup?.isVisible()).toBe(true);
        expect(outside.navpopup.isVisible()).toBe(true);
        const abort = vi.spyOn(parent, "abortDownloads");
        const abortOutside = vi.spyOn(outside.navpopup, "abortDownloads");
        outside.navpopup.parentPopup = new mod.popup.Navpopup();
        waiting.dispatchEvent(mouseEvent("mouseover"));
        expect(waiting.navpopup?.noshow).toBe(false);

        mod.events.setupTooltips(root, true);
        expect(parent.isVisible()).toBe(false);
        expect(child.navpopup?.isVisible()).toBe(false);
        expect(waiting.navpopup?.noshow).toBe(true);
        expect(abort).toHaveBeenCalled();
        expect(abortOutside).not.toHaveBeenCalled();
        expect(outside.navpopup.isVisible()).toBe(true);
        expect(mod.events.eventsState.current.link).toBeNull();
        vi.advanceTimersByTime(500);
        expect(waiting.navpopup?.isVisible()).toBe(false);
    });

    it("Document 接受旧四参数签名，包括 force 与父弹窗", async () => {
        const mod = await fresh();
        const firstOwner = Object.assign(new mod.popup.Navpopup(), { idNumber: 1, parentAnchor: null, delay: 0 });
        const otherOwner = Object.assign(new mod.popup.Navpopup(), { idNumber: 2, parentAnchor: null, delay: 0 });
        mod.events.setupTooltips(document, false, false, { owner: firstOwner });
        mod.events.setupTooltips(document, false, false, { owner: otherOwner });
        const link = wikiAnchor("Original");
        document.body.append(link);
        link.dispatchEvent(mouseEvent("mouseover"));
        expect(link.navpopup?.parentPopup).toBe(firstOwner);
        mod.events.setupTooltips(document, false, true, { owner: otherOwner });
        const other = wikiAnchor("Forced");
        document.body.append(other);
        other.dispatchEvent(mouseEvent("mouseover"));
        expect(other.navpopup?.parentPopup).toBe(otherOwner);
        mod.events.setupTooltips(document, true);
        const disabled = wikiAnchor("Disabled");
        document.body.append(disabled);
        disabled.dispatchEvent(mouseEvent("mouseover"));
        expect(disabled.navpopup).toBeUndefined();
        mod.events.setupTooltips(document);
        disabled.dispatchEvent(mouseEvent("mouseover"));
        expect(disabled.navpopup).toBeDefined();
    });

    it("组件阻止 mouseout 冒泡时，仍还原已经隐藏的原生提示", async () => {
        const mod = await fresh();
        const content = contentHost();
        const link = wikiAnchor("Foo");
        link.title = "native";
        content.append(link);
        mod.events.setupTooltips();
        link.dispatchEvent(mouseEvent("mouseover"));
        expect(link.title).toBe("");
        content.addEventListener("mouseout", (event) => {
            event.stopPropagation();
        });
        link.dispatchEvent(mouseEvent("mouseout"));
        expect(link.title).toBe("native");
    });

    it("悬停期间移除 href 后，只在真正离开链接时还原原生提示", async () => {
        const mod = await fresh();
        const content = contentHost();
        const link = wikiAnchor("Foo");
        const child = document.createElement("span");
        link.append(child);
        link.title = "原生提示";
        content.append(link);
        mod.events.setupTooltips();
        child.dispatchEvent(mouseEvent("mouseover"));
        expect(link.title).toBe("");

        link.removeAttribute("href");
        content.dispatchEvent(mouseEvent("mouseout"));
        child.dispatchEvent(mouseEvent("mouseout", { relatedTarget: link }));
        expect(link.title).toBe("");

        child.dispatchEvent(mouseEvent("mouseout", { relatedTarget: content }));
        expect(link.title).toBe("原生提示");
    });

    it("只有合格链接的 mousedown 才关闭弹窗，包括没有先悬停的链接", async () => {
        const mod = await fresh();
        const content = contentHost();
        const link = wikiAnchor("Inside");
        content.append(link);
        const outside = wikiAnchor("Outside");
        document.body.append(outside);
        mod.events.setupTooltips();
        const abort = vi.fn();
        mod.events.registerAbortAll(abort);
        document.dispatchEvent(mouseEvent("mousedown"));
        outside.dispatchEvent(mouseEvent("mousedown"));
        expect(abort).not.toHaveBeenCalled();
        link.dispatchEvent(mouseEvent("mousedown"));
        expect(abort).toHaveBeenCalledOnce();
    });

    it("修饰键尚未按下就离开链接时，移除临时键盘处理器", async () => {
        const mod = await fresh();
        setWindowOption("popupModifier", "ctrl");
        const content = contentHost();
        const link = wikiAnchor("Modifier");
        content.append(link);
        mod.events.setupTooltips();
        link.dispatchEvent(mouseEvent("mouseover"));
        expect(link.navpopup).toBeUndefined();
        const remove = vi.spyOn(document, "removeEventListener");
        link.dispatchEvent(mouseEvent("mouseout"));
        expect(remove).toHaveBeenCalledWith("keydown", link.modifierKeyHandler, false);
        document.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true }));
        expect(link.navpopup).toBeUndefined();
        remove.mockRestore();
    });

    it("父范围注销时立即清理待按修饰键的子链接，不让 body 下的浮层复开", async () => {
        const mod = await fresh();
        setWindowOption("popupModifier", "ctrl");
        const content = contentHost();
        const root = document.createElement("div");
        const origin = wikiAnchor("Origin");
        root.append(origin);
        content.append(root);
        mod.events.setupTooltips();
        origin.dispatchEvent(mouseEvent("mouseover", { ctrlKey: true }));
        const parent = origin.navpopup;
        if (!parent) {
            throw new Error("Parent popup was not created");
        }
        const slot = document.createElement("div");
        const child = wikiAnchor("Child");
        slot.append(child);
        parent.mainDiv.append(slot);
        mod.events.setupTooltips(slot, false, true, { owner: parent });
        child.dispatchEvent(mouseEvent("mouseover"));
        expect(child.modifierKeyHandler).toBeTypeOf("function");
        expect(child.navpopup).toBeUndefined();
        const remove = vi.spyOn(document, "removeEventListener");
        mod.events.setupTooltips(root, true);
        expect(remove).toHaveBeenCalledWith("keydown", child.modifierKeyHandler, false);
        document.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true }));
        expect(child.navpopup).toBeUndefined();
        remove.mockRestore();
    });

    it("按键前动态失去预览资格时不请求预览并移除临时处理器", async () => {
        const mod = await fresh();
        setWindowOption("popupModifier", "ctrl");
        const content = contentHost();
        const link = wikiAnchor("Changing");
        content.append(link);
        mod.events.setupTooltips();
        link.dispatchEvent(mouseEvent("mouseover"));
        link.remove();
        const remove = vi.spyOn(document, "removeEventListener");
        document.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true }));
        expect(remove).toHaveBeenCalledWith("keydown", link.modifierKeyHandler, false);
        expect(link.navpopup).toBeUndefined();
        remove.mockRestore();
    });

    it("关闭委托还原暂存的 originalTitle；未悬停的锚点不受影响", async () => {
        const mod = await fresh();
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.title = "原生提示";
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.title).toBe("");
        expect(a.originalTitle).toBe("原生提示");
        mod.events.setupTooltips(undefined, true);
        expect(a.title).toBe("原生提示");
        const untouched = wikiAnchor("Baz");
        content.append(untouched);
        // 未悬停过的链接没有暂存标题。
        mod.events.setupTooltips(content, true);
        expect(untouched.title).toBe("");
    });

    it("容器选择器链逐级回落：vector-2022 → mw_content → content → article → moeskin <article> → document", async () => {
        const mod = await fresh();
        expect(mod.events.defaultPopupsContainer()).toBe(document);
        const article = document.createElement("article");
        article.append(wikiAnchor("Moe"));
        document.body.append(article);
        expect(mod.events.defaultPopupsContainer()).toBe(article);
        const articleEl = document.createElement("div");
        articleEl.id = "article";
        document.body.append(articleEl);
        expect(mod.events.defaultPopupsContainer()).toBe(articleEl);
        const contentEl = document.createElement("div");
        contentEl.id = "content";
        document.body.append(contentEl);
        expect(mod.events.defaultPopupsContainer()).toBe(contentEl);
        const mwContent = document.createElement("div");
        mwContent.id = "mw_content";
        document.body.append(mwContent);
        expect(mod.events.defaultPopupsContainer()).toBe(mwContent);
        const vectorBody = document.createElement("div");
        vectorBody.className = "vector-body";
        const vectorSkin = document.createElement("div");
        vectorSkin.className = "skin-vector-2022";
        vectorSkin.append(vectorBody);
        document.body.append(vectorSkin);
        expect(mod.events.defaultPopupsContainer()).toBe(vectorBody);
    });

    it("popupOnlyArticleLinks=false 时容器为整个 document", async () => {
        const mod = await fresh();
        setWindowOption("popupOnlyArticleLinks", false);
        const bodyLink = wikiAnchor("Foo");
        document.body.append(bodyLink);
        mod.events.setupTooltips();
        bodyLink.dispatchEvent(mouseEvent("mouseover"));
        expect(bodyLink.navpopup).toBeDefined();
    });

    it("无 href 锚点跳过，其余照常绑定", async () => {
        const mod = await fresh();
        const content = contentHost();
        const plain = document.createElement("a");
        plain.textContent = "no href";
        const good = wikiAnchor("Foo");
        content.append(plain, good);
        mod.events.setupTooltips();
        plain.dispatchEvent(mouseEvent("mouseover"));
        expect(mod.events.eventsState.current.link).toBeNull();
        good.dispatchEvent(mouseEvent("mouseover"));
        expect(good.navpopup).toBeDefined();
    });

    it("数千个链接不逐条绑定，也无需等待分批扫描", async () => {
        const mod = await fresh();
        const content = contentHost();
        const anchors: HTMLAnchorElement[] = [];
        for (let i = 0; i < 3000; ++i) {
            const a = wikiAnchor(`Page${i}`);
            content.append(a);
            anchors.push(a);
        }
        mod.events.setupTooltips();
        expect(anchors.every((a) => !a.onmouseover && !a.onmouseout && !a.onmousedown)).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
        const last = anchors[2999];
        last.dispatchEvent(mouseEvent("mouseover"));
        expect(last.navpopup).toBeDefined();
    });
});

describe("链接排除（#toc 与 .nopopups）", () => {
    it("popupTocLinks=false（默认）时绑定完成后移除 #toc 内链接", async () => {
        const mod = await fresh();
        const content = contentHost();
        const normal = wikiAnchor("Foo");
        content.append(normal);
        const toc = document.createElement("div");
        toc.id = "toc";
        const tocLink = wikiAnchor("Section");
        toc.append(tocLink);
        content.append(toc);
        mod.events.setupTooltips();
        tocLink.dispatchEvent(mouseEvent("mouseover"));
        expect(tocLink.navpopup).toBeUndefined();
        normal.dispatchEvent(mouseEvent("mouseover"));
        expect(normal.navpopup).toBeDefined();
    });

    it("popupTocLinks=true 时保留 #toc 链接", async () => {
        const mod = await fresh();
        setWindowOption("popupTocLinks", true);
        const content = contentHost();
        const toc = document.createElement("div");
        toc.id = "toc";
        const tocLink = wikiAnchor("Section");
        toc.append(tocLink);
        content.append(toc);
        mod.events.setupTooltips();
        tocLink.dispatchEvent(mouseEvent("mouseover"));
        expect(tocLink.navpopup).toBeDefined();
    });

    it(".nopopups 容器内链接不绑定", async () => {
        const mod = await fresh();
        const content = contentHost();
        const span = document.createElement("span");
        span.className = "nopopups";
        const excluded = wikiAnchor("Foo");
        span.append(excluded);
        content.append(span);
        mod.events.setupTooltips();
        excluded.dispatchEvent(mouseEvent("mouseover"));
        expect(excluded.navpopup).toBeUndefined();
    });
});

describe("imagePopupsForImages 图片链接悬停", () => {
    it("false 时不装配图片链接弹窗、不发查询，保留原生 title", async () => {
        const mod = await fresh();
        setWindowOption("imagePopupsForImages", false);
        const content = contentHost();
        const file = wikiAnchor("File:Image.png");
        file.innerHTML = '<img alt="file">';
        const article = wikiAnchor("Article");
        article.innerHTML = '<picture><img alt="article"></picture>';
        const mixed = wikiAnchor("Mixed");
        mixed.innerHTML = '<span>文字</span><img alt="mixed">';
        const anchors = [file, article, mixed];
        for (const anchor of anchors) {
            anchor.title = "原生提示";
            content.append(anchor);
        }
        mod.events.setupTooltips();
        const request = vi.spyOn(XMLHttpRequest.prototype, "open");
        for (const anchor of anchors) {
            const image = anchor.querySelector("img");
            expect(image).not.toBeNull();
            image?.dispatchEvent(mouseEvent("mouseover"));
            anchor.dispatchEvent(mouseEvent("mouseout"));
            expect(anchor.navpopup).toBeUndefined();
            expect(anchor.title).toBe("原生提示");
        }
        // 图文共用同一链接时，整个锚点按图片链接处理。
        mixed.querySelector("span")?.dispatchEvent(mouseEvent("mouseover"));
        vi.advanceTimersByTime(1000);
        expect(mixed.navpopup).toBeUndefined();
        expect(mod.events.eventsState.current.links).toEqual([]);
        expect(mod.events.eventsState.idNumber).toBe(0);
        expect(document.querySelectorAll(".navpopup")).toHaveLength(0);
        expect(loadAPIPreviewMock).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
        request.mockRestore();
    });

    it("默认为 true，文件图片链接仍装配原图片页预览", async () => {
        const mod = await fresh();
        expect(mod.options.getValueOf("imagePopupsForImages")).toBe(true);
        const content = contentHost();
        const file = wikiAnchor("File:Image.png");
        const img = document.createElement("img");
        file.append(img);
        content.append(file);
        mod.events.setupTooltips();
        img.dispatchEvent(mouseEvent("mouseover"));
        expect(file.navpopup).toBeDefined();
        expect(loadAPIPreviewMock).toHaveBeenCalledExactlyOnceWith("imagepagepreview", file.navpopup?.article, file.navpopup);
        const article = wikiAnchor("Article");
        article.innerHTML = '<picture><img alt="article"></picture>';
        content.append(article);
        article.querySelector("img")?.dispatchEvent(mouseEvent("mouseover"));
        expect(article.navpopup).toBeDefined();
    });

    it("false 时普通文件文字链接仍走图片页预览", async () => {
        const mod = await fresh();
        setWindowOption("imagePopupsForImages", false);
        const content = contentHost();
        const file = wikiAnchor("File:Image.png");
        file.textContent = "File:Image.png";
        content.append(file);
        mod.events.setupTooltips();
        file.dispatchEvent(mouseEvent("mouseover"));
        expect(file.navpopup).toBeDefined();
        expect(loadAPIPreviewMock).toHaveBeenCalledExactlyOnceWith("imagepagepreview", file.navpopup?.article, file.navpopup);
        const article = wikiAnchor("Article");
        article.textContent = "文字";
        content.append(article);
        article.dispatchEvent(mouseEvent("mouseover"));
        expect(article.navpopup).toBeDefined();
    });

    it("false 时预览槽内的图片点击和文字子弹窗仍保留", async () => {
        const mod = await fresh();
        setWindowOption("imagePopupsForImages", false);
        const content = contentHost();
        const origin = wikiAnchor("Article");
        content.append(origin);
        mod.events.setupTooltips();
        origin.dispatchEvent(mouseEvent("mouseover"));
        const owner = origin.navpopup;
        const slot = document.getElementById("popupPreview1");
        if (!owner || !slot) {
            throw new Error("预览槽未创建");
        }
        const image = wikiAnchor("File:Thumb.png");
        const img = document.createElement("img");
        image.append(img);
        const click = vi.fn((event: MouseEvent) => {
            event.preventDefault();
        });
        image.addEventListener("click", click);
        const text = wikiAnchor("File:Thumb.png");
        text.textContent = "文件描述页";
        slot.append(image, text);
        mod.events.setupTooltips(slot, false, false, { owner });
        loadAPIPreviewMock.mockClear();
        img.dispatchEvent(mouseEvent("mouseover"));
        expect(image.navpopup).toBeUndefined();
        expect(loadAPIPreviewMock).not.toHaveBeenCalled();
        img.dispatchEvent(mouseEvent("click"));
        expect(click).toHaveBeenCalledOnce();
        text.dispatchEvent(mouseEvent("mouseover"));
        expect(text.navpopup?.parentPopup).toBe(owner);
        expect(loadAPIPreviewMock).toHaveBeenCalledExactlyOnceWith("imagepagepreview", text.navpopup?.article, text.navpopup);
    });

    it("false 时直接入口、修饰键和悬停后变为图片链接均不能启动预览", async () => {
        const mod = await fresh();
        setWindowOption("imagePopupsForImages", false);
        setWindowOption("popupModifier", "ctrl");
        const content = contentHost();
        const file = wikiAnchor("File:Image.png");
        const img = document.createElement("img");
        file.append(img);
        const text = wikiAnchor("Text");
        content.append(file, text);
        mod.events.setupTooltips();
        img.dispatchEvent(mouseEvent("mouseover"));
        expect(file.modifierKeyHandler).toBeUndefined();
        document.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true }));
        mod.events.mouseOverWikiLink2(file, mouseEvent("mouseover", { ctrlKey: true }));
        expect(file.navpopup).toBeUndefined();

        text.dispatchEvent(mouseEvent("mouseover"));
        expect(text.modifierKeyHandler).toBeTypeOf("function");
        text.append(document.createElement("img"));
        document.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true }));
        expect(text.navpopup).toBeUndefined();
        expect(loadAPIPreviewMock).not.toHaveBeenCalled();
    });
});

describe("mouseOverWikiLink2 悬停主流程", () => {
    it("装配弹窗并登记域状态：fuzz/delay/idNumber/parentAnchor/article、links/linksHash、骨架渲染、pending 归零", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.title = "原生提示";
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        const navpop = a.navpopup;
        expect(navpop).toBeDefined();
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        expect(navpop.fuzz).toBe(5);
        expect(navpop.delay).toBe(500);
        expect(navpop.idNumber).toBe(1);
        expect(navpop.parentAnchor).toBe(a);
        expect(navpop.article?.value).toBe("Foo");
        expect(mod.events.eventsState.current.link).toBe(a);
        expect(mod.events.eventsState.current.article?.value).toBe("Foo");
        expect(mod.events.eventsState.current.links).toEqual([a]);
        expect(mod.events.eventsState.current.linksHash[a.href]).toBe(navpop);
        // 骨架已写入主 div（默认 shortmenus 结构，槽 id 后缀 = idNumber）
        expect(navpop.mainDiv.innerHTML).toContain('id="popupTopLinks1"');
        expect(navpop.mainDiv.innerHTML).toContain('id="popupPreview1"');
        // 预览分派段：pending 归零后转入条目预览（revision 查询已发起；本文件
        // 已打桩 loadAPIPreview，故 pending 记账不计入）
        expect(navpop.pending).toBe(0);
        expect(loadAPIPreviewMock).toHaveBeenCalledWith("revision", expect.anything(), navpop);
        // removeTitles=true：暂存并清空原生 title
        expect(a.title).toBe("");
        expect(a.originalTitle).toBe("原生提示");
        // 静止检测 interval + 600ms 位置检查 interval + 150ms 拖拽装配 timeout
        // （legacy actions.ts simplePopupContent 内联的 dragTimer）+ 100ms 位置
        // 检查 timeout（setPopupHTML 写入成功后的 legacy 直调；本用例中由
        // preview 域注册的 original.popupImage 填充器产生——它是本文件模块图里
        // 唯一已注册的槽键，navlink 填充器未引入）
        expect(navpop.isVisible()).toBe(false);
        expect(vi.getTimerCount()).toBe(4);
    });

    it("idNumber 计数器与 htmlout 当前弹窗 id 同步（setPopupHTML 缺省 id 回落）", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        const second = wikiAnchor("Bar");
        content.append(second);
        second.dispatchEvent(mouseEvent("mouseover"));
        expect(second.navpopup?.idNumber).toBe(2);
        mod.htmlout.setPopupHTML("X", "popupData");
        expect(document.getElementById("popupData2")?.innerHTML).toBe("X");
    });

    it("removeTitles=false 时不触碰原生 title", async () => {
        const mod = await fresh();
        setWindowOption("removeTitles", false);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.title = "保留";
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.title).toBe("保留");
        expect(a.originalTitle).toBeUndefined();
    });

    it("同链接且弹窗可见时跳过重复装配（骨架不重渲染）", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        expect(a.navpopup?.isVisible()).toBe(true);
        if (!a.navpopup) {
            throw new Error("navpopup missing");
        }
        a.navpopup.mainDiv.innerHTML = "<b>marker</b>";
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.navpopup.mainDiv.innerHTML).toBe("<b>marker</b>");
    });

    it("子弹窗：注册容器的 owner 成为 parentPopup", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        const owner = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        owner.idNumber = 7;
        owner.parentAnchor = null;
        owner.delay = 0;
        content.append(a);
        mod.events.setupTooltips(content, false, true, { owner });
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.navpopup?.parentPopup).toBe(owner);
    });

    it("registerHooks：普通预览默认宽度 408", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        expect(navpop.mainDiv.style.width).toBe("max-content");
        expect(navpop.mainDiv.style.minWidth).toBe("408px");
        expect(navpop.maxWidth).toBe(408);
    });

    it("历史预览使用宽布局，固定后不受悬停退出影响", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const anchor = wikiAnchor("Foo&action=history");
        content.append(anchor);
        mod.events.setupTooltips();
        hoverToShow(mod, anchor);
        const navpop = anchor.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        expect(navpop.maxWidth).toBe(560);
        navpop.togglePin();
        const second = wikiAnchor("Bar");
        content.append(second);
        hoverToShow(mod, second);
        mod.events.mouseOverWikiLink2(anchor);
        expect(navpop.pinned).toBe(true);
        mod.popup.Navpopup.tracker.setPosition(900, 700);
        expect(mod.events.posCheckerHook(navpop)()).toBe(false);
        Reflect.apply(mod.events.killPopup, anchor, [true]);
        expect(navpop.isVisible()).toBe(true);
        navpop.destroy();
    });

    it("popupMaxWidth 非数字时不注册 maxWidth 钩子", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupMaxWidth", "400");
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        expect(a.navpopup?.mainDiv.style.width).toBe("max-content");
        expect(a.navpopup?.mainDiv.style.minWidth).toBe("408px");
        expect(a.navpopup?.maxWidth).toBeUndefined();
    });

    it("simplePopupContent 对无弹窗锚点为 no-op（legacy 守卫）", async () => {
        const mod = await fresh();
        const a = wikiAnchor("Foo");
        expect(() => {
            mod.events.simplePopupContent(a, mod.title.Title.fromAnchor(a));
        }).not.toThrow();
    });

    it("nonsimplePopupContent 对无弹窗锚点为 no-op（legacy 守卫）", async () => {
        const mod = await fresh();
        const a = wikiAnchor("Foo");
        document.body.append(a);
        expect(() => {
            mod.events.nonsimplePopupContent(a, mod.title.Title.fromAnchor(a));
        }).not.toThrow();
        expect(loadAPIPreviewMock).not.toHaveBeenCalled();
    });
});

describe("simplePopups 简版渲染", () => {
    it("simplePopups 开启时结构默认强制 original", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("simplePopups", true);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(mod.options.optionStore.popupStructure).toBe("original");
        // original 布局：popupUserData 在 popupRedir 之前
        const html = a.navpopup?.mainDiv.innerHTML ?? "";
        expect(html.indexOf('id="popupUserData1"')).toBeLessThan(html.indexOf('id="popupRedir1"'));
    });

    it("用户已显式覆盖 popupStructure 时不强制 original", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("simplePopups", true);
        setWindowOption("popupStructure", "menus");
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(mod.options.optionStore.popupStructure).toBe("menus");
    });

    it("非 simplePopups（默认）保持 shortmenus 布局（popupUserData 在 popupRedir 之后）", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        const html = a.navpopup?.mainDiv.innerHTML ?? "";
        expect(html.indexOf('id="popupUserData1"')).toBeGreaterThan(html.indexOf('id="popupRedir1"'));
    });

    it("popupPreviewButton：simplePopups 下在 popupPreview 槽挂按钮，点击后 simpleNoMore 并隐藏按钮", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("simplePopups", true);
        setWindowOption("popupPreviewButton", true);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        const slot = document.getElementById("popupPreview1");
        expect(slot?.querySelector("div.popupPreviewButtonDiv")).not.toBeNull();
        const button = slot?.querySelector<HTMLElement>("span.popupPreviewButton");
        // 〔萌百〕"show preview" 键译为「禁用预览」（popupString 取串链）
        expect(button?.innerHTML).toBe(mod.strings.popupString("show preview"));
        expect(button?.innerHTML).toBe("禁用预览");
        if (!button) {
            throw new Error("preview button missing");
        }
        button.dispatchEvent(mouseEvent("click"));
        expect(a.simpleNoMore).toBe(true);
        expect(button.parentElement?.style.display).toBe("none");
    });

    it("popupPreviewButton 关闭（默认）时不挂按钮", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("simplePopups", true);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(document.getElementById("popupPreview1")?.innerHTML).toBe("");
    });

    it("simpleNoMore 已置位时不重复挂按钮", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("simplePopups", true);
        setWindowOption("popupPreviewButton", true);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.simpleNoMore = true;
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(document.getElementById("popupPreview1")?.innerHTML).toBe("");
    });
});

describe("修饰键（popupModifier）", () => {
    const ctrlEvent = (ctrlKey: boolean): MouseEvent => mouseEvent("keydown", { ctrlKey });

    it("action=enable（默认）：按下修饰键才弹", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupModifier", "ctrl");
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        mod.events.mouseOverWikiLink2(a, ctrlEvent(false));
        expect(a.navpopup).toBeUndefined();
        mod.events.mouseOverWikiLink2(a, ctrlEvent(true));
        expect(a.navpopup).toBeDefined();
    });

    it("action=disable：按下修饰键不弹", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupModifier", "ctrl");
        setWindowOption("popupModifierAction", "disable");
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        mod.events.mouseOverWikiLink2(a, ctrlEvent(true));
        expect(a.navpopup).toBeUndefined();
        mod.events.mouseOverWikiLink2(a, ctrlEvent(false));
        expect(a.navpopup).toBeDefined();
    });

    it("DOM0 mouseOverWikiLink 注册 document keydown（enable）并在 mouseOut 解绑；按键事件触发补弹", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupModifier", "ctrl");
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        const removeSpy = vi.spyOn(document, "removeEventListener");
        // mouseover 未按 ctrl：不弹，但挂上 keydown 监听
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.navpopup).toBeUndefined();
        expect(a.modifierKeyHandler).toBeTypeOf("function");
        document.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true }));
        expect(a.navpopup).toBeDefined();
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(removeSpy).toHaveBeenCalledWith("keydown", a.modifierKeyHandler, false);
        removeSpy.mockRestore();
    });

    it("action=disable 时监听挂在 keyup 上", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupModifier", "ctrl");
        setWindowOption("popupModifierAction", "disable");
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        const addSpy = vi.spyOn(document, "addEventListener");
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(addSpy).toHaveBeenCalledWith("keyup", a.modifierKeyHandler, false);
        addSpy.mockRestore();
    });

    it("mouseOverWikiLink2 直调且事件缺省：modifierPressed 经 window.event 判定修饰键", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupModifier", "ctrl");
        Reflect.defineProperty(window, "event", { value: mouseEvent("mouseover", { ctrlKey: true }), configurable: true });
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        // evt 缺省 → modifierPressed 回落 window.event 的 ctrlKey → 放行装配
        mod.events.mouseOverWikiLink2(a, undefined);
        expect(a.navpopup).toBeDefined();
        Reflect.deleteProperty(window, "event");
    });
});

describe("mouseOut 与隐藏流", () => {
    it("无弹窗：直接返回，不挂 tracker hook", async () => {
        const mod = await fresh();
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(mod.popup.Navpopup.tracker.hooks.size).toBe(0);
    });

    it("弹窗尚不可见：立即 banish（此后不再显示）", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        a.dispatchEvent(mouseEvent("mouseover"));
        a.dispatchEvent(mouseEvent("mouseout"));
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        expect(navpop.noshow).toBe(true);
        vi.advanceTimersByTime(2000);
        expect(navpop.isVisible()).toBe(false);
    });

    it("弹窗可见：还原 title 并把 posCheckerHook 挂上 tracker", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.title = "原生提示";
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(a.title).toBe("原生提示");
        expect(mod.popup.Navpopup.tracker.hooks.size).toBe(1);
    });

    it("固定后反复进出链接仅有一个位置检查，取消固定后隐藏及时注销", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupHideDelay", 0);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        const tracker = mod.popup.Navpopup.tracker;
        navpop.togglePin();
        for (let i = 0; i < 10; ++i) {
            a.dispatchEvent(mouseEvent("mouseover"));
            a.dispatchEvent(mouseEvent("mouseout"));
            mod.events.ensurePositionChecker(navpop);
            tracker.runHooks();
        }
        expect(tracker.hooks.size).toBe(1);
        expect(navpop.visible).toBe(true);
        navpop.togglePin();
        tracker.setPosition(900, 700);
        tracker.runHooks();
        expect(navpop.visible).toBe(false);
        expect(tracker.hooks.size).toBe(0);
        hoverToShow(mod, a);
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(tracker.hooks.size).toBe(1);
        const hideHooks = navpop.hooks.hide?.length;
        navpop.banish();
        expect(tracker.hooks.size).toBe(0);
        navpop.hide();
        hoverToShow(mod, a);
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(navpop.hooks.hide).toHaveLength(hideHooks ?? 0);
        navpop.banish();
        expect(tracker.hooks.size).toBe(0);
    });

    it("选区定时器与动态内容位置检查不会重复登记", async () => {
        const mod = await fresh();
        const navpop = new mod.popup.Navpopup();
        navpop.unhide();
        mod.events.runStopPopupTimer(navpop);
        mod.events.ensurePositionChecker(navpop);
        expect(mod.popup.Navpopup.tracker.hooks.size).toBe(0);
        expect(navpop.stopPopupTimer).toBeDefined();
        navpop.hide();
        navpop.unhide();
        mod.events.ensurePositionChecker(navpop);
        mod.events.runStopPopupTimer(navpop);
        expect(mod.popup.Navpopup.tracker.hooks.size).toBe(1);
        expect(navpop.stopPopupTimer).toBeUndefined();
        navpop.destroy();
        expect(mod.popup.Navpopup.tracker.hooks.size).toBe(0);
    });

    it("posCheckerHook：弹窗不可见返回 true 注销自身", async () => {
        const mod = await fresh();
        const navpop = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        navpop.idNumber = 1;
        navpop.parentAnchor = null;
        navpop.delay = 0;
        expect(mod.events.posCheckerHook(navpop)()).toBe(true);
    });

    it("posCheckerHook：tracker.dirty 时不做判定", async () => {
        const mod = await fresh();
        const navpop = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        navpop.idNumber = 1;
        navpop.parentAnchor = null;
        navpop.delay = 0;
        navpop.unhide();
        mod.popup.Navpopup.tracker.dirty = true;
        expect(mod.events.posCheckerHook(navpop)()).toBe(false);
        expect(navpop.noshow).toBe(false);
    });

    it("popupHideDelay=0：鼠标在弹窗外立即 banish 并还原锚点 title；在弹窗内保留", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupHideDelay", 0);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.title = "原生提示";
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.reposition(10, 10, true);
        const hook = mod.events.posCheckerHook(navpop);
        // 鼠标在弹窗内（fuzz=5 容差）：保留
        mod.popup.Navpopup.tracker.setPosition(12, 12);
        expect(hook()).toBe(false);
        expect(navpop.isVisible()).toBe(true);
        // 鼠标移出：立即隐藏并还原 title
        mod.popup.Navpopup.tracker.setPosition(500, 500);
        expect(hook()).toBe(true);
        expect(navpop.isVisible()).toBe(false);
        expect(a.title).toBe("原生提示");
    });

    it("popupHideDelay 默认 0.5s：首拍记录 mouseLeavingTime，回弹窗内清零，超时后 banish", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.reposition(10, 10, true);
        const hook = mod.events.posCheckerHook(navpop);
        mod.popup.Navpopup.tracker.setPosition(500, 500);
        // legacy mouseLeavingTime 为可选字段不初始化：hook 首拍前是 undefined
        expect(navpop.mouseLeavingTime).toBeUndefined();
        expect(hook()).toBe(false);
        expect(navpop.mouseLeavingTime).toBe(+new Date());
        // 鼠标回到弹窗上：清零离开时间
        mod.popup.Navpopup.tracker.setPosition(12, 12);
        expect(hook()).toBe(false);
        expect(navpop.mouseLeavingTime).toBeNull();
        // 再次离开并超过 hideDelay：banish
        mod.popup.Navpopup.tracker.setPosition(500, 500);
        expect(hook()).toBe(false);
        vi.advanceTimersByTime(501);
        mod.popup.Navpopup.tracker.setPosition(501, 501);
        expect(hook()).toBe(true);
        expect(navpop.isVisible()).toBe(false);
        expect(navpop.mouseLeavingTime).toBeNull();
    });

    it("菜单展开中（ul.popup_menu 可见）视为鼠标仍在弹窗上", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupHideDelay", 0);
        const navpop = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        navpop.idNumber = 1;
        navpop.parentAnchor = null;
        navpop.delay = 0;
        navpop.unhide();
        navpop.left = 10;
        navpop.top = 10;
        const menu = document.createElement("ul");
        menu.className = "popup_menu";
        Reflect.defineProperty(menu, "offsetWidth", { value: 120, configurable: true });
        navpop.mainDiv.append(menu);
        mod.popup.Navpopup.tracker.setPosition(900, 900);
        // 非 popup_menu 的 ul 不参与判定（先挂一个干扰项）
        const other = document.createElement("ul");
        other.className = "other";
        navpop.mainDiv.prepend(other);
        expect(mod.events.posCheckerHook(navpop)()).toBe(false);
        expect(navpop.isVisible()).toBe(true);
    });

    it("checkPopupPosition 定时器每 600ms 对当前弹窗做水平限位", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        const spy = vi.spyOn(navpop, "fitViewport");
        vi.advanceTimersByTime(600);
        expect(spy).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(600);
        expect(spy).toHaveBeenCalledTimes(2);
        spy.mockRestore();
    });

    it("runStopPopupTimer：500ms 轮询 posChecker，hide 前置钩子清定时器；重复调用幂等", async () => {
        const mod = await fresh();
        setWindowOption("popupHideDelay", 0);
        const navpop = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        navpop.idNumber = 1;
        navpop.parentAnchor = null;
        navpop.delay = 0;
        navpop.unhide();
        navpop.left = 0;
        navpop.top = 0;
        stubGeometry(navpop.mainDiv, 100, 50);
        mod.events.runStopPopupTimer(navpop);
        expect(vi.getTimerCount()).toBe(1);
        mod.events.runStopPopupTimer(navpop);
        expect(vi.getTimerCount()).toBe(1);
        // 鼠标在弹窗外 + 无隐藏延迟：轮询拍触发 banish
        mod.popup.Navpopup.tracker.setPosition(800, 800);
        vi.advanceTimersByTime(500);
        expect(navpop.isVisible()).toBe(false);
        // hide 已清掉轮询定时器并复位句柄，再次 unhide + runStopPopupTimer 可重启
        expect(vi.getTimerCount()).toBe(0);
        expect(navpop.stopPopupTimer).toBeUndefined();
        navpop.unhide();
        mod.events.runStopPopupTimer(navpop);
        expect(vi.getTimerCount()).toBe(1);
    });

    it("pending 中间态重入：|| 左假右真组合走 simple/nonsimple 两侧；菜单展开中 mouseOut 视为仍在弹窗", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        // 首轮装配完成后 pending=0；置中间值并隐藏弹窗使 mouseOverWikiLink2
        // 重入（可见早退不再拦截），覆盖 ===null 的左假与 !==0 的右真组合
        navpop.pending = 3;
        navpop.hide();
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(navpop.pending).toBe(0);
        // 菜单展开（ul.popup_menu offsetWidth>0，jsdom 无布局故 stub）：
        // 鼠标远处 mouseOut 后 posCheckerHook 仍视为悬停，弹窗保留；
        // 前置一个非菜单 ul 覆盖循环的跳过分支
        navpop.unhide();
        navpop.reposition(10, 10, true);
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.mainDiv.append(document.createElement("ul"));
        const menu = document.createElement("ul");
        menu.className = "popup_menu";
        navpop.mainDiv.append(menu);
        Reflect.defineProperty(menu, "offsetWidth", { value: 100, configurable: true });
        mod.popup.Navpopup.tracker.setPosition(500, 500);
        a.dispatchEvent(mouseEvent("mouseout"));
        // 直接驱动 posCheckerHook（用例未 enable tracker 轮询）：鼠标远处但
        // 菜单展开（普通 ul 先被循环跳过）→ 视为仍在弹窗，首拍仅记离开时间
        const hook = mod.events.posCheckerHook(navpop);
        expect(hook()).toBe(false);
        expect(navpop.isVisible()).toBe(true);
        expect(navpop.mouseLeavingTime).toBe(+new Date());
    });

    it("分支补面：originalTitle 已存不覆盖、pending=0 重入不重渲染、非菜单 ul 跳过、checkPopupPosition 空链路", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        a.title = "原生";
        content.append(a);
        mod.events.setupTooltips();
        // current.link 为空：checkPopupPosition 的空链路
        mod.events.checkPopupPosition();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        expect(a.originalTitle).toBe("原生");
        // popup_menu 但未展开（jsdom 无布局 offsetWidth 恒 0）：fuzzy 判定
        // 仍收起，鼠标远处 mouseOut 后直调 hook 走「记离开时间」分支
        const closed = document.createElement("ul");
        closed.className = "popup_menu";
        navpop.mainDiv.append(closed);
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.reposition(10, 10, true);
        navpop.unhide();
        mod.popup.Navpopup.tracker.setPosition(500, 500);
        a.dispatchEvent(mouseEvent("mouseout"));
        const hook = mod.events.posCheckerHook(navpop);
        expect(hook()).toBe(false);
        expect(navpop.mouseLeavingTime).toBe(+new Date());
        // pending=0 + 弹窗不可见 → 重入时两侧条件皆假：simple/nonsimple 均不
        // 重渲染；同时 removeTitle 第二次执行（originalTitle 已存，不再覆盖）
        navpop.hide();
        const spySimple = vi.spyOn(mod.events, "simplePopupContent");
        const spyNon = vi.spyOn(mod.events, "nonsimplePopupContent");
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(spySimple).not.toHaveBeenCalled();
        expect(spyNon).not.toHaveBeenCalled();
        spySimple.mockRestore();
        spyNon.mockRestore();
        expect(a.originalTitle).toBe("原生");
    });
});

describe("killPopup", () => {
    it("mousedown 全链路：解绑修饰键监听、banish 当前弹窗、中止全部下载、清位置检查定时器", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const abortAll = vi.fn();
        mod.events.registerAbortAll(abortAll);
        const removeSpy = vi.spyOn(document, "removeEventListener");
        expect(a.dispatchEvent(mouseEvent("mousedown"))).toBe(true);
        expect(a.navpopup?.isVisible()).toBe(false);
        expect(a.navpopup?.noshow).toBe(true);
        expect(mod.events.eventsState.current.link).toBeNull();
        expect(abortAll).toHaveBeenCalledTimes(1);
        expect(removeSpy).toHaveBeenCalledWith("keydown", a.modifierKeyHandler, false);
        expect(vi.getTimerCount()).toBe(0);
        expect(mod.events.eventsState.checkPopupPositionTimer).toBeNull();
        removeSpy.mockRestore();
    });

    it("current.link 为空时不炸（仅走空链路）", async () => {
        const mod = await fresh();
        const a = wikiAnchor("Foo");
        expect(Reflect.apply(mod.events.killPopup, a, [])).toBe(true);
    });

    it("popupShortcutKeys 开启时连带拆除 document.onkeypress", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        setWindowOption("popupShortcutKeys", true);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        expect(document.onkeypress).toBeTypeOf("function");
        Reflect.apply(mod.events.killPopup, a, []);
        expect(document.onkeypress).toBeNull();
    });

    it("registerAbortAll(null) 注销后 killPopup 不再调用", async () => {
        const mod = await fresh();
        const abortAll = vi.fn();
        mod.events.registerAbortAll(abortAll);
        mod.events.registerAbortAll(null);
        Reflect.apply(mod.events.killPopup, wikiAnchor("Foo"), []);
        expect(abortAll).not.toHaveBeenCalled();
    });
});

describe("htmlout 注册缝接线", () => {
    it("setupTooltips 后 setPopupHTML 的 100ms 位置检查接线 checkPopupPosition", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        const navpop = a.navpopup;
        if (!navpop) {
            throw new Error("navpopup missing");
        }
        const spy = vi.spyOn(navpop, "fitViewport");
        // 先错开 600ms 位置轮询的相位（hover 挂起的 interval 与本缝都调
        // checkPopupPosition，同帧到期会重复计数），使后续断言只数缝的这一次
        vi.advanceTimersByTime(101);
        spy.mockClear();
        mod.htmlout.setPopupHTML("x", "popupData", 1);
        vi.advanceTimersByTime(99);
        expect(spy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockRestore();
    });

    it("popTipsSoonFn 延迟注册子弹窗容器，链接由委托处理", async () => {
        const mod = await fresh();
        contentHost();
        mod.events.setupTooltips();
        // 模拟 TopLinks 槽：注册后即可由 document 委托处理链接。
        const slot = document.createElement("div");
        slot.id = "popupTopLinks3";
        const freshLink = wikiAnchor("NewLink");
        slot.append(freshLink);
        document.body.append(slot);
        mod.htmlout.popTipsSoonFn("popupTopLinks3")();
        vi.advanceTimersByTime(250);
        freshLink.dispatchEvent(mouseEvent("mouseover"));
        expect(freshLink.navpopup).toBeDefined();
    });
});

describe("位置检查随弹窗隐藏停表", () => {
    it("当前弹窗隐藏时停掉 600ms 位置检查", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        expect(mod.events.eventsState.checkPopupPositionTimer).not.toBeNull();
        a.navpopup?.banish();
        expect(mod.events.eventsState.checkPopupPositionTimer).toBeNull();
    });

    it("非当前弹窗隐藏不影响 600ms 位置检查", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Foo");
        const b = wikiAnchor("Bar");
        content.append(a, b);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        b.dispatchEvent(mouseEvent("mouseover"));
        vi.advanceTimersByTime(500);
        const timer = mod.events.eventsState.checkPopupPositionTimer;
        expect(timer).not.toBeNull();
        // 隐藏的弹窗不是当前悬停对象：定时器属于 B 的弹窗，不能被 A 的隐藏清掉
        a.navpopup?.banish();
        expect(mod.events.eventsState.checkPopupPositionTimer).toBe(timer);
    });
});

describe("弹窗实例上限与回收", () => {
    const boundPopup = (mod: Fresh, anchorEl: HTMLAnchorElement, idNumber: number): EventsNs.BoundNavpopup => {
        const navpop = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        navpop.idNumber = idNumber;
        navpop.parentAnchor = anchorEl;
        navpop.delay = 0;
        anchorEl.navpopup = navpop;
        return navpop;
    };

    it("登记表达到上限时先淘汰最旧条目再建新弹窗（无弹窗条目直接移除）", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("Fresh");
        content.append(a);
        mod.events.setupTooltips();
        // 预置 100 条无弹窗登记项（purgePopups 之后的形态）
        for (let i = 0; i < 100; ++i) {
            mod.events.eventsState.current.links.push(wikiAnchor(`Ghost${String(i)}`));
        }
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(mod.events.eventsState.current.links).toHaveLength(100);
        expect(mod.events.eventsState.current.links[0]?.href).toBe(`${TITLEBASE}Ghost1`);
        expect(a.navpopup).toBeTruthy();
    });

    it("淘汰跳过可见弹窗，销毁不可见弹窗并从 linksHash 摘除", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const visibleAnchor = wikiAnchor("Visible");
        const hiddenAnchor = wikiAnchor("Hidden");
        content.append(visibleAnchor, hiddenAnchor);
        mod.events.setupTooltips();
        const visiblePopup = boundPopup(mod, visibleAnchor, 1);
        visiblePopup.unhide();
        const hiddenPopup = boundPopup(mod, hiddenAnchor, 2);
        mod.events.eventsState.current.links.push(visibleAnchor, hiddenAnchor);
        mod.events.eventsState.current.linksHash[visibleAnchor.href] = visiblePopup;
        mod.events.eventsState.current.linksHash[hiddenAnchor.href] = hiddenPopup;
        for (let i = 2; i < 100; ++i) {
            mod.events.eventsState.current.links.push(wikiAnchor(`Ghost${String(i)}`));
        }
        const freshAnchor = wikiAnchor("Fresh");
        content.append(freshAnchor);
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        freshAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(visibleAnchor.navpopup).toBe(visiblePopup);
        expect(document.body.contains(visiblePopup.mainDiv)).toBe(true);
        expect(hiddenAnchor.navpopup).toBeNull();
        expect(document.body.contains(hiddenPopup.mainDiv)).toBe(false);
        expect(mod.events.eventsState.current.linksHash[hiddenAnchor.href]).toBeUndefined();
    });

    it("淘汰时 anchor.href 已变更：按注册时记录的键摘除 linksHash，不误删新 href 条目", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const hiddenAnchor = wikiAnchor("Hidden");
        const otherAnchor = wikiAnchor("Changed");
        content.append(hiddenAnchor, otherAnchor);
        mod.events.setupTooltips();
        const oldHref = hiddenAnchor.href;
        hiddenAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(mod.events.eventsState.current.linksHash[oldHref]).toBe(hiddenAnchor.navpopup);
        const otherPopup = boundPopup(mod, otherAnchor, 4);
        // 绑定后 href 变更：淘汰时必须按注册时记录的旧键清除，且不触碰新 href 对应条目
        hiddenAnchor.href = `${TITLEBASE}Changed`;
        mod.events.eventsState.current.linksHash[hiddenAnchor.href] = otherPopup;
        for (let i = 1; i < 100; ++i) {
            mod.events.eventsState.current.links.push(wikiAnchor(`Ghost${String(i)}`));
        }
        const freshAnchor = wikiAnchor("Fresh");
        content.append(freshAnchor);
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        freshAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(hiddenAnchor.navpopup).toBeNull();
        expect(mod.events.eventsState.current.linksHash[oldHref]).toBeUndefined();
        expect(mod.events.eventsState.current.linksHash[hiddenAnchor.href]).toBe(otherPopup);
    });

    it("所有已注册弹窗均可见且无法驱逐时停止新建弹窗，严格守住 100 上限", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        for (let i = 0; i < 100; ++i) {
            const visibleAnchor = wikiAnchor(`Visible${String(i)}`);
            content.append(visibleAnchor);
            const vp = boundPopup(mod, visibleAnchor, i + 1);
            vp.unhide();
            mod.events.eventsState.current.links.push(visibleAnchor);
            mod.events.eventsState.current.linksHash[visibleAnchor.href] = vp;
        }
        const overflowAnchor = wikiAnchor("Overflow");
        content.append(overflowAnchor);
        mod.events.setupTooltips();
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        overflowAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(overflowAnchor.navpopup).toBeUndefined();
        expect(mod.events.eventsState.current.links).toHaveLength(100);
        expect(document.body.querySelectorAll("div.navpopup")).toHaveLength(100);
        expect(mod.events.eventsState.current.linksHash[overflowAnchor.href]).toBeUndefined();
    });

    it("purgePopups 后再次悬停已登记锚点：移除旧占位，不重复入队也不误淘汰新弹窗", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const reusedAnchor = wikiAnchor("Reused");
        const victimAnchor = wikiAnchor("Victim");
        content.append(reusedAnchor, victimAnchor);
        mod.events.setupTooltips();
        const victimPopup = boundPopup(mod, victimAnchor, 9);
        // 模拟 purgePopups 后的登记表形态：reusedAnchor 仍在队首但 navpopup=null
        reusedAnchor.navpopup = null;
        mod.events.eventsState.current.links.push(reusedAnchor, victimAnchor);
        for (let i = 2; i < 100; ++i) {
            mod.events.eventsState.current.links.push(wikiAnchor(`Ghost${String(i)}`));
        }
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        reusedAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(mod.events.eventsState.current.links).toHaveLength(100);
        expect(mod.events.eventsState.current.links.filter((x) => x === reusedAnchor)).toHaveLength(1);
        expect(reusedAnchor.navpopup).toBeTruthy();

        // 再建一个新弹窗触发淘汰：应淘汰队首最旧的 victimAnchor，而不是刚重建的 reusedAnchor
        const extraAnchor = wikiAnchor("Extra");
        content.append(extraAnchor);
        extraAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(victimAnchor.navpopup).toBeNull();
        expect(document.body.contains(victimPopup.mainDiv)).toBe(false);
        expect(reusedAnchor.navpopup).toBeTruthy();
    });

    it("淘汰跳过有可见后代的祖先，无可见后代时连同不可见后代一起销毁并清空 current.link", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();

        // 分支 A：不可见祖先有可见孙代 → 不可淘汰，跳过后淘汰独立不可见弹窗
        const ancestorAnchor = wikiAnchor("Ancestor");
        content.append(ancestorAnchor);
        const ancestorPop = boundPopup(mod, ancestorAnchor, 1);
        const childAnchor = wikiAnchor("Child");
        ancestorPop.mainDiv.append(childAnchor);
        const childPop = boundPopup(mod, childAnchor, 2);
        childPop.parentPopup = ancestorPop;
        const grandchildAnchor = wikiAnchor("Grandchild");
        childPop.mainDiv.append(grandchildAnchor);
        const grandchildPop = boundPopup(mod, grandchildAnchor, 3);
        grandchildPop.parentPopup = childPop;
        grandchildPop.unhide();

        const disposableAnchor = wikiAnchor("Disposable");
        content.append(disposableAnchor);
        const disposablePop = boundPopup(mod, disposableAnchor, 4);

        mod.events.eventsState.current.links.push(ancestorAnchor, childAnchor, grandchildAnchor, disposableAnchor);
        mod.events.eventsState.current.linksHash[ancestorAnchor.href] = ancestorPop;
        mod.events.eventsState.current.linksHash[childAnchor.href] = childPop;
        mod.events.eventsState.current.linksHash[grandchildAnchor.href] = grandchildPop;
        mod.events.eventsState.current.linksHash[disposableAnchor.href] = disposablePop;
        for (let i = 4; i < 100; ++i) {
            const visAnchor = wikiAnchor(`Vis${String(i)}`);
            content.append(visAnchor);
            const vp = boundPopup(mod, visAnchor, i + 1);
            vp.unhide();
            mod.events.eventsState.current.links.push(visAnchor);
        }

        const freshAnchor = wikiAnchor("Fresh");
        content.append(freshAnchor);
        mod.events.setupTooltips();
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        freshAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(ancestorAnchor.navpopup).toBe(ancestorPop);
        expect(childAnchor.navpopup).toBe(childPop);
        expect(disposableAnchor.navpopup).toBeNull();
        expect(mod.events.eventsState.current.links).toHaveLength(100);

        // 分支 B：孙代隐藏后，祖先及其全部不可见后代一起被淘汰，current.link 若命中亦清空
        grandchildPop.hide();
        mod.events.eventsState.current.link = childAnchor;
        const freshAnchor2 = wikiAnchor("Fresh2");
        content.append(freshAnchor2);
        freshAnchor2.dispatchEvent(mouseEvent("mouseover"));
        expect(ancestorAnchor.navpopup).toBeNull();
        expect(childAnchor.navpopup).toBeNull();
        expect(grandchildAnchor.navpopup).toBeNull();
        expect(ancestorPop.parentPopup).toBeNull();
        expect(childPop.parentPopup).toBeNull();
        expect(grandchildPop.parentPopup).toBeNull();
        expect(document.body.contains(ancestorPop.mainDiv)).toBe(false);
        expect(document.body.contains(childPop.mainDiv)).toBe(false);
        expect(document.body.contains(grandchildPop.mainDiv)).toBe(false);
        expect(mod.events.eventsState.current.linksHash[ancestorAnchor.href]).toBeUndefined();
        expect(mod.events.eventsState.current.linksHash[childAnchor.href]).toBeUndefined();
        expect(mod.events.eventsState.current.linksHash[grandchildAnchor.href]).toBeUndefined();
        expect(mod.events.eventsState.current.link).toBe(freshAnchor2);
        expect(mod.events.eventsState.current.links).toHaveLength(98);
    });

    it("淘汰后代时若 current.link 指向被淘汰祖先而后续中止建窗，current.link 归零", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const oldAnchor = wikiAnchor("Old");
        content.append(oldAnchor);
        const oldPop = boundPopup(mod, oldAnchor, 1);
        mod.events.eventsState.current.links.push(oldAnchor);
        mod.events.eventsState.current.link = oldAnchor;
        for (let i = 1; i < 100; ++i) {
            const visAnchor = wikiAnchor(`V${String(i)}`);
            content.append(visAnchor);
            const vp = boundPopup(mod, visAnchor, i + 1);
            vp.unhide();
            mod.events.eventsState.current.links.push(visAnchor);
        }
        const newAnchor = wikiAnchor("New");
        content.append(newAnchor);
        mod.events.setupTooltips();
        mod.popup.Navpopup.tracker.setPosition(30, 40);
        newAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(oldAnchor.navpopup).toBeNull();
        expect(document.body.contains(oldPop.mainDiv)).toBe(false);
        expect(newAnchor.navpopup).toBeTruthy();
        expect(mod.events.eventsState.current.link).toBe(newAnchor);
    });

    it("复用仍可见的弹窗时仍遵守 removeTitles（mouseOut 恢复后重悬停再次剥离）；达到上限未建窗时保留原生 title", async () => {
        const mod = await fresh();
        stubClientWidth(1000);
        const content = contentHost();
        const a = wikiAnchor("TitleKeep");
        a.title = "原生标题";
        content.append(a);
        mod.events.setupTooltips();
        hoverToShow(mod, a);
        expect(a.title).toBe("");
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(a.title).toBe("原生标题");
        // 弹窗仍可见时移回同一链接：需重新剥离原生 title
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.title).toBe("");
        // removeTitles 关闭时复用可见弹窗不剥离 title
        mod.options.optionStore.removeTitles = false;
        a.dispatchEvent(mouseEvent("mouseout"));
        expect(a.title).toBe("原生标题");
        a.dispatchEvent(mouseEvent("mouseover"));
        expect(a.title).toBe("原生标题");

        // 100 个弹窗全员可见时新建被阻断：保留链接原生 title
        mod.options.optionStore.removeTitles = true;
        for (let i = 1; i < 100; ++i) {
            const va = wikiAnchor(`Vis${String(i)}`);
            content.append(va);
            const vp = boundPopup(mod, va, i + 10);
            vp.unhide();
            mod.events.eventsState.current.links.push(va);
        }
        const blocked = wikiAnchor("Blocked");
        blocked.title = "保留原标题";
        content.append(blocked);
        blocked.dispatchEvent(mouseEvent("mouseover"));
        expect(blocked.navpopup).toBeUndefined();
        expect(blocked.title).toBe("保留原标题");
    });

    it("弹窗销毁后待触发的 popTipsSoonFn 跳过扫描，不污染正文链接 popData", async () => {
        const mod = await fresh();
        const content = contentHost();
        const articleAnchor = wikiAnchor("ArticleLink");
        content.append(articleAnchor);
        mod.events.setupTooltips();
        const np = new mod.popup.Navpopup() as EventsNs.BoundNavpopup;
        np.idNumber = 77;
        np.setInnerHTML('<div id="popupTopLinks77"><a href="https://zh.moegirl.org.cn/index.php?title=Sub">Sub</a></div>');
        mod.htmlout.popTipsSoonFn("popupTopLinks77", null, { owner: np })();
        np.destroy();
        vi.advanceTimersByTime(250);
        articleAnchor.dispatchEvent(mouseEvent("mouseover"));
        expect(articleAnchor.navpopup?.parentPopup).toBeUndefined();
    });
});
