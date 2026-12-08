// 事件流域：链接事件委托（容器链/#toc 与 .nopopups 排除）、
// 悬停主流程（mouseOverWikiLink/mouseOverWikiLink2，含修饰键与 simplePopups
// 简版渲染）、隐藏流（mouseOut/posCheckerHook/checkPopupPosition/
// runStopPopupTimer）与 killPopup。行为基准 = legacy actions.ts + mouseout.ts
// （commit 02c8dec）。
//
// 与 legacy 的结构差异：pg.current/pg.timer/pg.idNumber 动态域收敛为本模块
// 自持的 eventsState；downloader 域的 abortAllDownloads 改为 registerAbortAll
// 注册缝（阶段 2 注册）；htmlout 的「写入后位置检查」「tips 重扫」两个直调点
// 由 setupTooltips 首次调用时幂等接线（对应 legacy 模块级静态 import 的效果）。
import { getValueOf, optionStore, setDefault } from "./options.ts";
import { fillEmptySpans, popupHTML, registerPositionChecker, registerTooltipScanner, setPopupHTML, setPopupIdNumber } from "./htmlout.ts";
import { setupDraggable } from "./drag.ts";
import { Navpopup } from "./popup.ts";
import { Title, isPopupLink } from "../title/title.ts";
import { popupString } from "./strings.ts";
import { doSelectionPopup } from "./selection.ts";
import { addPopupShortcuts, rmPopupShortcuts } from "./shortcutkeys.ts";
// 预览分派段（legacy actions.ts 160-335）落在 preview/dispatch 域：本域只保留
// 调用点与同名入口的转发（见下方 nonsimplePopupContent）
import { nonsimplePopupContent as dispatchNonsimplePopupContent } from "../preview/dispatch.ts";
import { popupRedlinkHTML } from "../preview/dab.ts";

// events 域在 Navpopup 实例上装配的跨域字段（legacy Navpopup 同名成员；popup
// 域不感知标题/父子弹窗/延迟，由本域在 newNavpopup 时补齐）
declare module "./popup.ts" {
    interface Navpopup {
        article?: Title | null;
        // exactOptionalPropertyTypes：owner 取自可选链，需显式含 undefined
        parentPopup?: Navpopup | null | undefined;
        delay?: number;
        hasPopupMenu?: boolean;
        linksHashKey?: string | undefined;
    }
}

// 「已装配弹窗」：newNavpopup 构造后 idNumber/parentAnchor/delay 必已赋值
// （运行时不变量，类型层经交集收紧——结构与 htmlout 的 PopupLike 对接）
export type BoundNavpopup = Navpopup & { idNumber: number; parentAnchor: HTMLAnchorElement | null; delay: number };

// 子弹窗扫描随行数据（legacy setupTooltips 的 popData）：owner 指向宿主弹窗
export type AnchorPopData = { owner?: BoundNavpopup } & Record<string, unknown>;

declare global {
    interface HTMLAnchorElement {
        // 悬停后挂到锚点上的弹窗（legacy a.navpopup）
        navpopup?: BoundNavpopup | null;
        // 修饰键监听（DOM0 mouseover 时挂到 document、mouseOut/killPopup 摘除）
        modifierKeyHandler?: (evt: Event) => void;
        // 简易弹窗已被用户展开的标记（legacy a.simpleNoMore）
        simpleNoMore?: boolean;
    }
}

// legacy pg.current 的等价物：当前悬停链接/标题、已建弹窗的锚点登记表
export interface EventsCurrentState {
    link: HTMLAnchorElement | null;
    article: Title | null;
    links: HTMLAnchorElement[];
    // href → navpopup 复用表（legacy pg.current.linksHash）
    linksHash: Record<string, BoundNavpopup>;
}

export interface EventsDomainState {
    current: EventsCurrentState;
    // 跨弹窗编号（legacy pg.idNumber；与 htmlout 的 setPopupIdNumber 同步）
    idNumber: number;
    // 600ms 重定位轮询（legacy pg.timer.checkPopupPosition）
    checkPopupPositionTimer: ReturnType<typeof setInterval> | null;
}

export const eventsState: EventsDomainState = {
    current: { link: null, article: null, links: [], linksHash: {} },
    idNumber: 0,
    checkPopupPositionTimer: null,
};

// 「中止全部下载」注册缝：legacy killPopup 直调 downloader.abortAllDownloads；
// 阶段 2 的 net 域在此注册后生效，未注册时等价于无事可中止
let abortAllFn: (() => void) | null = null;

export const registerAbortAll = (fn: (() => void) | null): void => {
    abortAllFn = fn;
};

// 600ms 位置检查的停止入口。legacy 只在下次悬停或 killPopup 时停表，弹窗隐藏后
// 仍每 600ms 读一次布局；改为在“当前弹窗隐藏”时停（见 newNavpopup 的 hide 钩子）
export const stopPositionChecker = (): void => {
    if (eventsState.checkPopupPositionTimer) {
        clearInterval(eventsState.checkPopupPositionTimer);
        eventsState.checkPopupPositionTimer = null;
    }
};

export const removePopupFromLinksHash = (anchor: HTMLAnchorElement, navpop: Navpopup): void => {
    const key = navpop.linksHashKey ?? anchor.href;
    if (eventsState.current.linksHash[key] === navpop) {
        Reflect.deleteProperty(eventsState.current.linksHash, key);
    }
};

// 悬停过的链接各留一个 div.navpopup 与一份预览 HTML，legacy 从不回收，
// 会话越长内存越高。上限内按创建顺序淘汰最旧的不可见弹窗（性能修复，见 semantic-notes）
const MAX_LIVE_POPUPS = 100;

const isDescendantPopup = (candidate: BoundNavpopup, parent: BoundNavpopup): boolean => {
    let cur = candidate.parentPopup;
    while (cur) {
        if (cur === parent) {
            return true;
        }
        cur = cur.parentPopup;
    }
    return false;
};

const evictAnchor = (anchor: HTMLAnchorElement): void => {
    const navpop = anchor.navpopup;
    if (navpop) {
        removePopupFromLinksHash(anchor, navpop);
        navpop.destroy();
        navpop.parentPopup = null;
    }
    if (eventsState.current.link === anchor) {
        eventsState.current.link = null;
    }
    anchor.navpopup = null;
    anchor.simpleNoMore = false;
};

const evictOldestPopup = (): boolean => {
    const links = eventsState.current.links;
    for (let i = 0; i < links.length; ++i) {
        const anchor = links[i];
        const navpop = anchor.navpopup;
        if (!navpop) {
            links.splice(i, 1);
            evictAnchor(anchor);
            return true;
        }
        if (navpop.isVisible()) {
            continue;
        }
        const subtree: HTMLAnchorElement[] = [anchor];
        let hasVisibleDescendant = false;
        for (const other of links) {
            const otherPop = other.navpopup;
            if (otherPop && isDescendantPopup(otherPop, navpop)) {
                if (otherPop.isVisible()) {
                    hasVisibleDescendant = true;
                    break;
                }
                subtree.push(other);
            }
        }
        if (hasVisibleDescendant) {
            continue;
        }
        const toRemove = new Set(subtree);
        for (let k = links.length - 1; k >= 0; --k) {
            if (toRemove.has(links[k])) {
                links.splice(k, 1);
            }
        }
        for (const target of subtree) {
            evictAnchor(target);
        }
        return true;
    }
    return false;
};

// Keep registration at the container level. A WeakMap doesn't retain detached
// AJAX content or destroyed popup slots, and new links need no setup of their own.
let tooltipScopes = new WeakMap<Element, AnchorPopData | null | false>();
let documentTooltipScope: AnchorPopData | null | undefined;
let defaultTooltipScope: Element | Document | null = null;
let tooltipDelegation = false;
let tooltipsDisabled = false;
let hoveredAnchor: HTMLAnchorElement | null = null;

const getTooltipScope = (root: Element, oldAncestors?: readonly Element[]): AnchorPopData | null | undefined => {
    // If the article was detached, resolve again. The fallback document must
    // also be rechecked so a transient gap can't permanently widen the scope.
    if (defaultTooltipScope?.isConnected === false || defaultTooltipScope === document && getValueOf("popupOnlyArticleLinks")) {
        defaultTooltipScope = defaultPopupsContainer();
    }
    let scope: AnchorPopData | null | false | undefined;
    let depth = 0;
    for (let parent: Element | null = root; parent; parent = oldAncestors ? oldAncestors[depth++] ?? null : parent.parentElement) {
        const registration = tooltipScopes.get(parent);
        // Removing a subtree takes precedence over implicit and nested scopes.
        if (registration === false) {
            return undefined;
        }
        if (scope === undefined) {
            if (registration !== undefined) {
                scope = registration;
            } else if (parent.classList.contains("navpopup")) {
                // A popup needs a registered slot even in whole-page mode.
                scope = false;
            } else if (parent === defaultTooltipScope) {
                scope = null;
            }
        }
    }
    if (scope === false) {
        return undefined;
    }
    if (scope !== undefined) {
        return scope;
    }
    return documentTooltipScope === undefined && defaultTooltipScope === document ? null : documentTooltipScope;
};

const eventAnchor = (target: EventTarget | null): HTMLAnchorElement | null => {
    const element = target instanceof Element ? target : null;
    const anchor = element?.closest("a[href]");
    return anchor instanceof HTMLAnchorElement ? anchor : null;
};

const crossedAnchorBoundary = (anchor: HTMLAnchorElement, related: EventTarget | null): boolean => !(related instanceof Node) || !anchor.contains(related);

const onTooltipOver = (event: MouseEvent): void => {
    const anchor = eventAnchor(event.target);
    if (!anchor || !crossedAnchorBoundary(anchor, event.relatedTarget)
        || getTooltipScope(anchor) === undefined || !isPopupLink(anchor)
        || !getValueOf("popupTocLinks") && anchor.closest("#toc")) {
        return;
    }
    if (hoveredAnchor && hoveredAnchor !== anchor) {
        Reflect.apply(mouseOut, hoveredAnchor, []);
    }
    hoveredAnchor = anchor;
    mouseOverWikiLink(anchor, event);
};

const onTooltipOut = (event: MouseEvent): void => {
    // The hovered link may have lost href since mouseover. A mouseout
    // reaching the document still has a DOM node as its target.
    const anchor = hoveredAnchor;
    if (anchor && anchor.contains(event.target as Node | null) && crossedAnchorBoundary(anchor, event.relatedTarget)) {
        hoveredAnchor = null;
        Reflect.apply(mouseOut, anchor, []);
    }
};

const onTooltipDown = (event: MouseEvent): void => {
    const anchor = eventAnchor(event.target);
    if (anchor && getTooltipScope(anchor) !== undefined && isPopupLink(anchor)
        && (getValueOf("popupTocLinks") || !anchor.closest("#toc"))) {
        if (hoveredAnchor) {
            removeModifierKeyHandler(hoveredAnchor);
            restoreTitle(hoveredAnchor);
            hoveredAnchor = null;
        }
        Reflect.apply(killPopup, anchor, []);
    }
};

export const setupTooltips = (
    root?: Element | Document | null,
    remove = false,
    force = false,
    popData: AnchorPopData | null = null,
): void => {
    if (remove) {
        if (root instanceof Element) {
            tooltipScopes.set(root, false);
            if (hoveredAnchor && root.contains(hoveredAnchor)) {
                removeModifierKeyHandler(hoveredAnchor);
                restoreTitle(hoveredAnchor);
                hoveredAnchor = null;
            }
            for (const anchor of eventsState.current.links) {
                let belongsToRoot = root.contains(anchor);
                // 子弹窗在 body 下，按父弹窗归属一起关闭。
                for (let parent = anchor.navpopup?.parentPopup; !belongsToRoot && parent; parent = parent.parentPopup) {
                    belongsToRoot = root.contains(parent.parentAnchor ?? null);
                }
                if (belongsToRoot) {
                    restoreTitle(anchor);
                    anchor.navpopup?.banish(); // hide() 只中止该弹窗的下载。
                    if (eventsState.current.link === anchor) {
                        eventsState.current.link = null;
                    }
                }
            }
            return;
        }
        if (hoveredAnchor) {
            removeModifierKeyHandler(hoveredAnchor);
            restoreTitle(hoveredAnchor);
            hoveredAnchor = null;
        }
        for (const anchor of eventsState.current.links) {
            restoreTitle(anchor);
        }
        const editor = document.editform?.wpTextbox1;
        if (editor?.onmouseup === doSelectionPopup) {
            editor.onmouseup = null;
        }
        document.removeEventListener("mouseover", onTooltipOver);
        document.removeEventListener("mouseout", onTooltipOut, true);
        document.removeEventListener("mousedown", onTooltipDown);
        tooltipDelegation = false;
        defaultTooltipScope = null;
        tooltipScopes = new WeakMap();
        documentTooltipScope = undefined;
        if (!root) {
            tooltipsDisabled = true;
        }
        return;
    }
    // Explicit disable lasts until reload, even if async boot hasn't finished.
    if (tooltipsDisabled) {
        return;
    }
    if (!root) {
        defaultTooltipScope = defaultPopupsContainer();
        if (getValueOf("popupOnEditSelection") && document.editform?.wpTextbox1) {
            document.editform.wpTextbox1.onmouseup = doSelectionPopup;
        }
    } else {
        const previous = root instanceof Element ? tooltipScopes.get(root) : documentTooltipScope;
        if (force || previous === undefined || previous === false) {
            if (root instanceof Element) {
                tooltipScopes.set(root, popData);
            } else {
                documentTooltipScope = popData;
            }
        }
    }
    if (!tooltipDelegation) {
        wireHtmloutSeams();
        tooltipDelegation = true;
        document.addEventListener("mouseover", onTooltipOver);
        // Always clean up a tracked hover, even if a widget stops mouseout.
        document.addEventListener("mouseout", onTooltipOut, true);
        document.addEventListener("mousedown", onTooltipDown);
    }
};

// 在同步搬移前记录祖先；初始化完成后仍可按原位置判断范围。
export const captureAnnotationTooltipScopes = ($content: JQuery<Element>): () => void => {
    const snapshots = $content.toArray().filter((root) => root.isConnected).map((root) => {
        const ancestors: Element[] = [];
        for (let parent = root.parentElement; parent; parent = parent.parentElement) {
            ancestors.push(parent);
        }
        return { root, ancestors, noPopups: !!root.closest(".nopopups"), inToc: !!root.closest("#toc") };
    });
    return () => {
        for (const { root, ancestors, noPopups, inToc } of snapshots) {
            const scope = noPopups || inToc && !getValueOf("popupTocLinks") ? undefined : getTooltipScope(root, ancestors);
            if (scope === undefined) {
                // 明确排除才能阻止搬到 body 后落入全页范围。
                setupTooltips(root, true);
            } else {
                setupTooltips(root, false, false, scope);
            }
        }
    };
};

// 容器选择器链〔萌百〕：vector-2022（现行 Vector 皮肤正文容器）→ Moeskin
// 历史 #mw_content → 通用 #content → #article → Moeskin 裸 <article>，逐级
// 回落至 document；popupOnlyArticleLinks=false 时全站绑定
export const defaultPopupsContainer = (): Element | Document => {
    if (getValueOf("popupOnlyArticleLinks")) {
        const moeskinArticle = document.getElementsByTagName("article")[0] as Element | undefined;
        return document.querySelector(".skin-vector-2022 .vector-body")
            ?? document.getElementById("mw_content")
            ?? document.getElementById("content")
            ?? document.getElementById("article")
            ?? moeskinArticle
            ?? document;
    }
    return document;
};

const removeTitle = (a: HTMLAnchorElement): void => {
    // 空串是有效暂存哨兵：originalTitle 为空串（锚点本无 title）时不再覆盖；
    // 不用 ??=（es2021 语法，产物目标 es2020 禁用）
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
    if (!a.originalTitle) {
        a.originalTitle = a.title;
    }
    a.title = "";
};

export const restoreTitle = (a: HTMLAnchorElement): void => {
    if (a.title || !a.originalTitle) {
        return;
    }
    a.title = a.originalTitle;
};

export const removeModifierKeyHandler = (a: HTMLAnchorElement): void => {
    // 两类键都摘（挂时只挂其一，多余一侧的摘除是 no-op——legacy 原样）
    document.removeEventListener("keydown", a.modifierKeyHandler as EventListener, false);
    document.removeEventListener("keyup", a.modifierKeyHandler as EventListener, false);
};

const mouseOverWikiLink = (a: HTMLAnchorElement, event: MouseEvent): void => {
    if (getValueOf("popupModifier")) {
        const action = getValueOf("popupModifierAction");
        // enable=按下才触发（keydown）；disable=按下屏蔽、松开放行（keyup）
        const key = action === "disable" ? "keyup" : "keydown";
        removeModifierKeyHandler(a);
        a.modifierKeyHandler = (e: Event): void => {
            mouseOverWikiLink2(a, e as MouseEvent);
        };
        document.addEventListener(key, a.modifierKeyHandler, false);
    }
    mouseOverWikiLink2(a, event);
};

const modifierPressed = (_evt?: MouseEvent): boolean => {
    let evt = _evt;
    // 唯一调用方 isCorrectModifier 已保证 popupModifier 为真值，此处不再判空
    const mod = getValueOf("popupModifier");
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- ??= 是 es2021 语法，产物目标 es2020 禁用
    if (evt === undefined) {
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- legacy window.event 回退是上游行为
        evt = window.event as MouseEvent | undefined;
    }
    // popupModifier 形如 "ctrl"/"shift"，据此读事件上的 ctrlKey/shiftKey
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- mod 运行时为 "ctrl"/"shift" 字符串，照搬 legacy
    return !!(evt && mod && (evt as unknown as Record<string, unknown>)[`${String(mod).toLowerCase()}Key`]);
};

const isCorrectModifier = (_a: HTMLAnchorElement, evt?: MouseEvent): boolean => {
    if (!getValueOf("popupModifier")) {
        return true;
    }
    const action = getValueOf("popupModifierAction");
    return action === "enable" && modifierPressed(evt) || action === "disable" && !modifierPressed(evt);
};

export const mouseOverWikiLink2 = (a: HTMLAnchorElement, evt?: MouseEvent): void => {
    if (!isCorrectModifier(a, evt)) {
        return;
    }
    if (a === eventsState.current.link && a.navpopup?.isVisible()) {
        if (getValueOf("removeTitles")) {
            removeTitle(a);
        }
        return;
    }
    const article = Title.fromAnchor(a);
    if (!a.navpopup) {
        // purgePopups / togglePreviews 会清掉 a.navpopup 但保留 links 登记项；
        // 重建前先摘除旧占位，避免同一锚点重复入队导致后续按“最旧顺序”误淘汰新弹窗
        const existingIndex = eventsState.current.links.indexOf(a);
        if (existingIndex !== -1) {
            eventsState.current.links.splice(existingIndex, 1);
        }
        const created = newNavpopup(a, article);
        if (!created) {
            return;
        }
        a.navpopup = created;
        created.linksHashKey = a.href;
        eventsState.current.linksHash[a.href] = created;
        eventsState.current.links.push(a);
    }
    if (getValueOf("removeTitles")) {
        removeTitle(a);
    }
    eventsState.current.link = a;
    if (getValueOf("simplePopups") && !optionStore.popupStructure) {
        // 仅在运行时缓存尚未固化结构时改默认值：用户 window 覆盖仍随后生效
        setDefault("popupStructure", "original");
    }
    eventsState.current.article = article;
    const navpop = a.navpopup;
    if (navpop.pending === null || navpop.pending !== 0) {
        simplePopupContent(a, article);
    }
    navpop.showSoonIfStable(navpop.delay);
    if (eventsState.checkPopupPositionTimer) {
        clearInterval(eventsState.checkPopupPositionTimer);
    }
    eventsState.checkPopupPositionTimer = setInterval(checkPopupPosition, 600);
    if (getValueOf("simplePopups")) {
        if (getValueOf("popupPreviewButton") && !a.simpleNoMore) {
            const d = document.createElement("div");
            d.className = "popupPreviewButtonDiv";
            const s = document.createElement("span");
            d.appendChild(s);
            s.className = "popupPreviewButton";
            (s as unknown as Record<string, unknown>)[`on${getValueOf("popupPreviewButtonEvent") as string}`] = (): void => {
                a.simpleNoMore = true;
                d.style.display = "none";
                nonsimplePopupContent(a, article);
            };
            s.innerHTML = popupString("show preview");
            setPopupHTML(d, "popupPreview", navpop.idNumber);
        }
    }
    if (navpop.pending !== 0) {
        nonsimplePopupContent(a, article);
    }
};

// 简版骨架渲染：结构骨架 + 逐槽填充 + 可拖拽装配（150ms 延迟绑定在
// setupDraggable 内）+ 红链槽写入
export const simplePopupContent = (a: HTMLAnchorElement, article: Title): void => {
    const navpop = a.navpopup;
    if (!navpop) {
        return;
    }
    navpop.hasPopupMenu = false;
    navpop.setInnerHTML(popupHTML(a));
    fillEmptySpans({ navpopup: navpop });
    setupDraggable(navpop);
    // 红链槽（legacy :275-277）：popupRedlinkRemoval 开启且锚点 className 恰为
    // "new" 时追加「移除该链接」入口。<br> 前缀与 className 严格相等判定
    // （非 classList.contains）都是上游原样，照搬勿修
    if (getValueOf("popupRedlinkRemoval") && a.className === "new") {
        setPopupHTML(`<br>${popupRedlinkHTML(article)}`, "popupRedlink", navpop.idNumber);
    }
};

// 完整预览装配已整体迁至 preview/dispatch.ts（legacy actions.ts 160-335 的分派
// 段照搬）；本域保留同名入口：mouseOverWikiLink2 的调用点与对外契约不变，实现
// 原样转发（无行为差异）
export const nonsimplePopupContent = (a: HTMLAnchorElement, article: Title): void => {
    dispatchNonsimplePopupContent(a, article);
};

const registerHooks = (np: Navpopup): void => {
    const popupMaxWidth = getValueOf("popupMaxWidth");
    if (typeof popupMaxWidth === "number") {
        const setMaxWidth = function (this: Navpopup): void {
            this.mainDiv.style.maxWidth = `${popupMaxWidth}px`;
            this.maxWidth = popupMaxWidth;
        };
        np.addHook(setMaxWidth, "unhide", "before");
    }
    np.addHook(addPopupShortcuts, "unhide", "after");
    np.addHook(rmPopupShortcuts, "hide", "before");
};

const newNavpopup = (a: HTMLAnchorElement, article: Title): BoundNavpopup | null => {
    while (eventsState.current.links.length >= MAX_LIVE_POPUPS) {
        if (!evictOldestPopup()) {
            return null;
        }
    }
    // 构造后立即补齐 idNumber/parentAnchor/delay，满足 BoundNavpopup 不变式
    const navpopup = new Navpopup() as BoundNavpopup;
    navpopup.fuzz = 5;
    navpopup.delay = +(getValueOf("popupDelay") as string | number) * 1e3;
    navpopup.idNumber = ++eventsState.idNumber;
    // htmlout 的 setPopupHTML 缺省 id 回落值与弹窗编号同步（legacy 共用 pg.idNumber）
    setPopupIdNumber(navpopup.idNumber);
    navpopup.parentAnchor = a;
    navpopup.parentPopup = getTooltipScope(a)?.owner;
    navpopup.article = article;
    registerHooks(navpopup);
    // 当前弹窗隐藏时停掉 600ms 位置轮询；其他弹窗（如仍可见的父弹窗）隐藏
    // 不影响该定时器，避免误停别人的监控
    navpopup.addHook(() => {
        if (eventsState.current.link?.navpopup === navpopup) {
            stopPositionChecker();
        }
    }, "hide", "before");
    return navpopup;
};

export function killPopup(this: GlobalEventHandlers): boolean {
    removeModifierKeyHandler(this as HTMLAnchorElement);
    if (getValueOf("popupShortcutKeys")) {
        rmPopupShortcuts();
    }
    const navpop = eventsState.current.link?.navpopup;
    if (navpop) {
        navpop.banish();
    }
    eventsState.current.link = null;
    if (abortAllFn) {
        abortAllFn();
    }
    stopPositionChecker();
    return true;
}

// 鼠标是否「仍可视为在弹窗上」：任一 popup_menu 菜单展开（offsetWidth>0，
// jsdom 无布局时恒 0 = 视为收起）即算在弹窗上——菜单浮层常超出弹窗矩形
const fuzzyCursorOffMenus = (_x: number | undefined, _y: number | undefined, _fuzz: number, parent: HTMLElement): boolean => {
    const uls = parent.getElementsByTagName("ul");
    for (const ul of uls) {
        if (ul.className === "popup_menu" && ul.offsetWidth > 0) {
            return false;
        }
    }
    return true;
};

export const checkPopupPosition = (): void => {
    const navpop = eventsState.current.link?.navpopup;
    if (navpop) {
        navpop.limitHorizontalPosition();
    }
};

export function mouseOut(this: GlobalEventHandlers): void {
    const a = this as HTMLAnchorElement;
    removeModifierKeyHandler(a);
    restoreTitle(a);
    if (!a.navpopup) {
        return;
    }
    if (!a.navpopup.isVisible()) {
        a.navpopup.banish();
        return;
    }
    Navpopup.tracker.addHook(posCheckerHook(a.navpopup));
}

// 返回 true 请求从 tracker 注销自身（弹窗已隐藏或已完成隐藏）
export const posCheckerHook = (navpop: Navpopup): () => boolean => () => {
    if (!navpop.isVisible()) {
        return true;
    }
    if (Navpopup.tracker.dirty) {
        return false;
    }
    const x = Navpopup.tracker.x,
        y = Navpopup.tracker.y;
    const mouseOverNavpop = navpop.isWithin(x, y) || !fuzzyCursorOffMenus(x, y, navpop.fuzz, navpop.mainDiv);
    let t = getValueOf("popupHideDelay");
    if (t) {
        t = (t as number) * 1e3;
    }
    if (!t) {
        if (!mouseOverNavpop) {
            if (navpop.parentAnchor) {
                restoreTitle(navpop.parentAnchor);
            }
            navpop.banish();
            return true;
        }
        return false;
    }
    const d = +new Date();
    if (!navpop.mouseLeavingTime) {
        navpop.mouseLeavingTime = d;
        return false;
    }
    if (mouseOverNavpop) {
        navpop.mouseLeavingTime = null;
        return false;
    }
    if (d - navpop.mouseLeavingTime > (t as number)) {
        navpop.mouseLeavingTime = null;
        navpop.banish();
        return true;
    }
    return false;
};

// 选区弹窗等无锚点场景的兜底轮询（500ms 独立于 tracker；hide 时经前置钩子停表）
export const runStopPopupTimer = (navpop: Navpopup): void => {
    if (!navpop.stopPopupTimer) {
        navpop.stopPopupTimer = setInterval(posCheckerHook(navpop), 500);
        navpop.addHook(() => {
            clearInterval(navpop.stopPopupTimer);
            navpop.stopPopupTimer = undefined;
            return true;
        }, "hide", "before");
    }
};

// Register the htmlout callbacks alongside the delegated listeners.
const wireHtmloutSeams = (): void => {
    registerPositionChecker(checkPopupPosition);
    registerTooltipScanner((root, popData): void => {
        // PopupLike is shaped for htmlout; the owner here is a BoundNavpopup.
        setupTooltips(root, false, true, (popData ?? null) as unknown as AnchorPopData | null);
    });
};
