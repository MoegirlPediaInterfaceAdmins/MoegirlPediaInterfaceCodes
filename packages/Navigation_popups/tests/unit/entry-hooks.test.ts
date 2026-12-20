// 入口层验证委托容器、局部刷新、Echo 浮层和初始化顺序。
import { afterEach, describe, expect, it, vi } from "vitest";
import { installMw, type MockApi, type MockMw } from "#packages/Navigation_popups/tests/helpers/mockMw.ts";
import { SPECIAL_PAGE_ALIASES, SITEBASE, TITLEBASE } from "#packages/Navigation_popups/tests/helpers/wikiFixtures.ts";
import { assume } from "#packages/Navigation_popups/src/core/tools.ts";
import type * as BootNs from "#packages/Navigation_popups/src/boot.ts";
import type * as EventsNs from "#packages/Navigation_popups/src/core/events.ts";
import type * as PopupNs from "#packages/Navigation_popups/src/core/popup.ts";
import type * as StateNs from "#packages/Navigation_popups/src/state.ts";

type Boot = typeof BootNs;
type Events = typeof EventsNs;
type Popup = typeof PopupNs;
type StateModule = typeof StateNs;
type BoundNavpopup = EventsNs.BoundNavpopup;

interface FreshOptions {
    /** ready 前预置的 body HTML（初始 .mw-parser-output 扫描用） */
    bodyHtml?: string;
    /** readyState 桩（默认 complete：ready 回调内直接 boot） */
    readyState?: string;
    /** mw.Api.get 返回挂起 promise，由用例经 resolveGet 放行（延迟装配用例） */
    deferApiGet?: boolean;
    beforeEntry?: (mw: MockMw) => void;
}

interface Fresh {
    boot: Boot;
    events: Events;
    mw: MockMw;
    popup: Popup;
    state: StateModule;
    api: MockApi;
    /** deferApiGet 时指向挂起 promise 的 resolver */
    resolveGet: (response: unknown) => void;
}

const tick = async (): Promise<void> => {
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
};

// jsdom 的 document.readyState 是原型 getter，在实例上定义可写属性遮蔽之
// （entry.test.ts 先例）
const setReadyState = (state: string): void => {
    Reflect.defineProperty(document, "readyState", {
        get: () => state,
        configurable: true,
    });
};

let currentPopup: Popup | null = null;

const fresh = async (options: FreshOptions = {}): Promise<Fresh> => {
    vi.resetModules();
    const installed = installMw({ config: { wgArticlePath: "/wiki/$1" } });
    vi.stubGlobal("location", {
        hostname: SITEBASE,
        port: "",
        protocol: "https:",
        href: `https://${SITEBASE}/wiki/`,
    });
    setReadyState(options.readyState ?? "complete");
    if (options.bodyHtml) {
        document.body.innerHTML = options.bodyHtml;
    }
    Reflect.deleteProperty(window, "pg");
    const [boot, events, popup, siteinfo, stateMod] = await Promise.all([
        import("#packages/Navigation_popups/src/boot.ts"),
        import("#packages/Navigation_popups/src/core/events.ts"),
        import("#packages/Navigation_popups/src/core/popup.ts"),
        import("#packages/Navigation_popups/src/api/siteinfo.ts"),
        import("#packages/Navigation_popups/src/state.ts"),
    ]);
    currentPopup = popup;
    // mw.Api 单例在 fetchSpecialPageNames 内惰性创建，故先取句柄再编程响应
    // （boot.test.ts 先例）
    siteinfo.getMwApi();
    const api = assume(installed.apiInstances[0]);
    let resolveGet: (response: unknown) => void = () => {
        // 非 deferApiGet 分支的占位：没有挂起的请求可放行
    };
    if (options.deferApiGet) {
        api.get.mockReturnValue(new Promise((resolve) => {
            resolveGet = resolve;
        }));
    } else {
        api.get.mockResolvedValue({ query: { specialpagealiases: SPECIAL_PAGE_ALIASES } });
    }
    options.beforeEntry?.(installed.mw);
    // entry 的 ready 回调（boot 调度 + hook 装配）在 import 之后的宏任务里执行
    await import("#packages/Navigation_popups/src/entry.ts");
    await tick();
    return { boot, events, mw: installed.mw, popup, state: stateMod, api, resolveGet };
};

// 初始化序列跑完的强前提：completed 之后 setupPopups(callback) 才是同步回调，
// 用例里「fire hook 后立刻断言」才有确定性
const waitSetup = async (f: Fresh): Promise<void> => {
    await vi.waitFor(() => {
        expect(f.boot.setupPopups.completed).toBe(true);
    });
};

// #content 容器与一条站内链接（绝对 URL 走 titlebase——location 是桩，
// 相对 URL 会按 jsdom 的 localhost 文档基址解析，匹配不上站点正则）
const hostWithLink = (name: string, options: { id?: string; classes?: string; attach?: boolean } = {}): { container: HTMLElement; a: HTMLAnchorElement } => {
    const container = document.createElement("div");
    if (options.id) {
        container.id = options.id;
    }
    if (options.classes) {
        container.className = options.classes;
    }
    const a = document.createElement("a");
    a.href = `${TITLEBASE}${name}`;
    a.append(document.createTextNode(name));
    container.append(a);
    if (options.attach !== false) {
        document.body.append(container);
    }
    return { container, a };
};

const fireAnnotationBeforeMove = (mw: MockMw, root: HTMLElement): void => {
    const $root = $(root);
    if (root.isConnected) {
        $root.data("annotationTooltipOrigin", {
            ancestors: $root.parents().toArray(),
            noPopups: !!root.closest(".nopopups"),
            inToc: !!root.closest("#toc"),
        });
    }
    mw.hook("moegirl.annotation.beforeMove").fire($root);
};

// 「已装配弹窗」的最小形态（BoundNavpopup 不变式由 events 域的 newNavpopup
// 保证，此处手工构造给 eventsState 的登记表预置脏状态）
const boundNavpop = (f: Fresh, id: number): BoundNavpopup => {
    const navpop = new f.popup.Navpopup() as BoundNavpopup;
    navpop.idNumber = id;
    navpop.parentAnchor = null;
    navpop.delay = 0;
    return navpop;
};

afterEach(async () => {
    (await import("#packages/Navigation_popups/src/core/events.ts")).setupTooltips(undefined, true);
    currentPopup?.Navpopup.tracker.disable();
    currentPopup = null;
    $(window).off("load");
    document.body.innerHTML = "";
    document.onmousemove = null;
    Reflect.deleteProperty(window, "pg");
    Reflect.deleteProperty(document, "readyState");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const hover = (a: HTMLAnchorElement): void => {
    a.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
};

describe("入口的委托范围", () => {
    it("初始化时处理正文以及既有的 .mw-parser-output 容器", async () => {
        const f = await fresh({
            readyState: "loading",
            bodyHtml: `<div id="content"><div class="mw-parser-output" id="mw-content-text"><a href="${TITLEBASE}Body">Body</a></div></div>`
                + `<div class="mw-parser-output"><a href="${TITLEBASE}Extra">Extra</a></div>`,
        });
        await waitSetup(f);
        const bodyLink = assume(document.querySelector<HTMLAnchorElement>("#mw-content-text a"));
        const extraLink = assume(document.querySelector<HTMLAnchorElement>(".mw-parser-output:not(#mw-content-text) a"));
        hover(bodyLink);
        expect(bodyLink.navpopup).toBeDefined();
        hover(extraLink);
        expect(extraLink.navpopup).toBeDefined();
    });

    it("wikipage.content 注册替换后的多个容器，后插入链接无需重扫", async () => {
        const f = await fresh({ bodyHtml: '<div id="content"></div>' });
        await waitSetup(f);
        const first = hostWithLink("Alpha", { id: "mw-content-text" });
        const second = hostWithLink("Gamma");
        const outside = hostWithLink("Outside");
        f.mw.hook("wikipage.content").fire($([first.container, second.container]));
        hover(outside.a);
        expect(outside.a.navpopup).toBeUndefined();

        const later = document.createElement("a");
        later.href = `${TITLEBASE}New`;
        first.container.append(later);
        for (const link of [first.a, second.a, later]) {
            expect(link.onmouseover).toBeNull();
            hover(link);
            expect(link.navpopup).toBeDefined();
        }
        first.container.remove();
        const replacement = hostWithLink("Replacement", { id: "mw-content-text" });
        f.mw.hook("wikipage.content").fire($(replacement.container));
        hover(replacement.a);
        expect(replacement.a.navpopup).toBeDefined();
    });

    it("注解移出正文后仍可预览，不接管浮层里的其他内容", async () => {
        const f = await fresh({ bodyHtml: '<div id="content"></div>' });
        await waitSetup(f);
        const article = assume(document.getElementById("content"));
        const annotation = hostWithLink("Footnote", { classes: "annotation-content", attach: false });
        const other = hostWithLink("Other", { attach: false });
        article.append(annotation.container);
        const overlay = $("<div>").addClass("annotation-popup").appendTo(document.body);

        // 对应 site-js：先通知，再由 OOUI 把节点移到 body 下的浮层。
        fireAnnotationBeforeMove(f.mw, annotation.container);
        overlay.append(annotation.container, other.container);
        expect(annotation.a.onmouseover).toBeNull();
        hover(annotation.a);
        expect(annotation.a.navpopup).toBeDefined();
        hover(other.a);
        expect(other.a.navpopup).toBeUndefined();
    });

    it("不启用原本不在预览范围内的注解", async () => {
        Reflect.set(window, "popupTocLinks", false);
        try {
            const f = await fresh({
                bodyHtml: '<div id="content"><div class="nopopups"></div><div id="toc"></div></div><aside></aside>',
            });
            await waitSetup(f);
            const overlay = $("<div>").addClass("annotation-popup").appendTo(document.body);
            for (const ancestor of [".nopopups", "#toc", "aside", null]) {
                const { container, a } = hostWithLink("Excluded", { classes: "annotation-content", attach: false });
                if (ancestor) {
                    $(ancestor).append(container);
                }
                fireAnnotationBeforeMove(f.mw, container);
                overlay.append(container);
                hover(a);
                expect(a.navpopup).toBeUndefined();
            }
        } finally {
            Reflect.deleteProperty(window, "popupTocLinks");
        }
    });

    it("全页模式仍保留注解移出前的排除规则", async () => {
        Reflect.set(window, "popupTocLinks", false);
        Reflect.set(window, "popupOnlyArticleLinks", false);
        try {
            const f = await fresh({ bodyHtml: '<div id="content"><div class="nopopups"></div><div id="toc"></div></div>' });
            await waitSetup(f);
            const overlay = $("<div>").appendTo(document.body);
            for (const ancestor of [".nopopups", "#toc", "#content"]) {
                const { container, a } = hostWithLink("Footnote", { classes: "annotation-content", attach: false });
                $(ancestor).append(container);
                fireAnnotationBeforeMove(f.mw, container);
                overlay.append(container);
                hover(a);
                if (ancestor === "#content") {
                    expect(a.navpopup).toBeDefined();
                } else {
                    expect(a.navpopup).toBeUndefined();
                }
            }
        } finally {
            Reflect.deleteProperty(window, "popupTocLinks");
            Reflect.deleteProperty(window, "popupOnlyArticleLinks");
        }
    });

    it("初始化期间移走注解仍可使用随后登记的动态内容范围", async () => {
        const f = await fresh({ deferApiGet: true, bodyHtml: '<div id="content"></div>' });
        const source = $("<section>").appendTo(document.body);
        const { container, a } = hostWithLink("DeferredAnnotation", { classes: "annotation-content", attach: false });
        source.append(container);
        fireAnnotationBeforeMove(f.mw, container);
        document.body.append(container);
        f.mw.hook("wikipage.content").fire(source);
        hover(a);
        expect(a.navpopup).toBeUndefined();
        f.resolveGet({ query: { specialpagealiases: SPECIAL_PAGE_ALIASES } });
        await waitSetup(f);
        hover(a);
        expect(a.navpopup).toBeDefined();
    });

    it("晚载入时恢复多个已移出的注解范围，并在消费后清除原始位置", async () => {
        const first = hostWithLink("First", { classes: "annotation-content", attach: false });
        const blocked = hostWithLink("Blocked", { classes: "annotation-content", attach: false });
        const inlineNote = hostWithLink("InlineNote", { classes: "moe-inline-note-content", attach: false });
        const pageInfo = hostWithLink("PageInfo", { classes: "page-info-protection-content", attach: false });
        const last = hostWithLink("Last", { classes: "annotation-content", attach: false });
        const all = [first, blocked, inlineNote, pageInfo, last];
        const f = await fresh({
            bodyHtml: '<div id="content"><div class="nopopups"></div></div><div class="annotation-popup"></div><div class="moe-inline-note-popup"></div><div class="page-info-protection-popup"></div>',
            beforeEntry: (mw) => {
                for (const item of all) {
                    $(item === blocked ? ".nopopups" : "#content").append(item.container);
                    const popupClass = item === inlineNote ? "moe-inline-note-popup" : item === pageInfo ? "page-info-protection-popup" : "annotation-popup";
                    if (popupClass !== "annotation-popup") {
                        item.container.setAttribute("data-moe-annotation-popup-content", "");
                    }
                    fireAnnotationBeforeMove(mw, item.container);
                    $(`.${popupClass}`).append(item.container);
                }
            },
        });
        await waitSetup(f);
        for (const { container, a } of all) {
            expect($(container).data("annotationTooltipOrigin")).toBeUndefined();
            hover(a);
            if (container === blocked.container) {
                expect(a.navpopup).toBeUndefined();
            } else {
                expect(a.navpopup).toBeDefined();
            }
        }
    });

    it("Echo 浮层只注册 .mw-echo-state 子树", async () => {
        const f = await fresh({ bodyHtml: '<div id="content"></div>' });
        await waitSetup(f);
        const overlay = $("<div>").append(
            `<div class="mw-echo-state"><a href="${TITLEBASE}Echo">Echo</a></div>`,
            `<div class="mw-echo-other"><a href="${TITLEBASE}Other">Other</a></div>`,
        );
        f.mw.hook("ext.echo.overlay.beforeShowingOverlay").fire(overlay);
        overlay.appendTo(document.body);
        const inside = assume(overlay.find<HTMLAnchorElement>(".mw-echo-state a")[0]);
        const outside = assume(overlay.find<HTMLAnchorElement>(".mw-echo-other a")[0]);
        hover(outside);
        expect(outside.navpopup).toBeUndefined();
        hover(inside);
        expect(inside.navpopup).toBeDefined();
    });
});

describe("可见弹窗的位置守卫注册", () => {
    it("只给 isVisible() 的弹窗注册 posCheckerHook，无弹窗的链接跳过", async () => {
        const f = await fresh();
        await waitSetup(f);
        const addHook = vi.spyOn(f.popup.Navpopup.tracker, "addHook");
        const bare = document.createElement("a");
        const hiddenLink = document.createElement("a");
        hiddenLink.navpopup = boundNavpop(f, 1);
        const visibleLink = document.createElement("a");
        const visible = boundNavpop(f, 2);
        visible.visible = true;
        visibleLink.navpopup = visible;
        f.events.eventsState.current.links = [bare, hiddenLink, visibleLink];
        f.mw.hook("wikipage.content").fire($(document.createElement("div")));
        expect(addHook).toHaveBeenCalledTimes(1);
        // 注册的确是 visible 弹窗的 posCheckerHook：弹窗不再可见后请求注销自身
        const hook = assume(addHook.mock.calls[0]?.[0]);
        visible.visible = false;
        expect(hook()).toBe(true);
    });
});

describe("setupPopups 初始化顺序", () => {
    it("初始化挂起时不处理悬停，放行后注册 hook 的容器", async () => {
        const f = await fresh({ deferApiGet: true, bodyHtml: '<div id="content"></div>' });
        expect(f.boot.setupPopups.completed).toBeUndefined();
        const { container, a } = hostWithLink("Deferred");
        f.mw.hook("wikipage.content").fire($(container));
        await tick();
        hover(a);
        expect(a.navpopup).toBeUndefined();
        f.resolveGet({ query: { specialpagealiases: SPECIAL_PAGE_ALIASES } });
        await waitSetup(f);
        hover(a);
        expect(a.navpopup).toBeDefined();
    });
});
