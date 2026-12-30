// 弹窗本体域：Navpopup 类——div.navpopup 生命周期、hooks 系统、定位与
// 层级、显示/隐藏/banish、静止检测（showSoonIfStable）、下载中止集合。
// 行为基准 = legacy navpopup.ts（commit 02c8dec）。
// downloads 只约定最小中止接口 { abort() }：阶段 2 的 downloader 域把在途
// 下载注册进集合，hide/banish 时逐个中止并清空（banish 经 hide 生效）。
import { log } from "./log.ts";
import { Drag } from "./drag.ts";
import { Mousetracker } from "./mousetracker.ts";
import { bindPopupMenus, closePopupMenus, positionPopupMenu } from "./menu.ts";
import type { Title } from "../title/title.ts";

// 在途下载的最小中止接口：具体 Downloader（阶段 2 net 域）实现之
export interface AbortableDownload {
    abort(): void;
}

// hook 以弹窗实例为 this 调用；返回真值表示请求注销自身
export type PopupHookFn = (this: Navpopup) => unknown;

interface HookEntry {
    hook: PopupHookFn;
    when: string;
    hookId: string | null;
}

// 主 div 的扩展面：navpopup 反向引用是“从 DOM 侧取回弹窗对象”的上游惯例
type NavpopupDiv = HTMLDivElement & { navpopup?: Navpopup };

export class Navpopup {
    static uid = 0;
    // 1000：起始 z-index，高于普通页面内容；每次置顶自增
    static highest = 1e3;
    // 纯状态构造（Mousetracker 构造不碰 DOM），符合「模块顶层零副作用」
    // 对静态初始化的豁免；对 document.onmousemove 的接管只在 enable() 后
    static tracker = new Mousetracker();
    uid = Navpopup.uid++;
    visible = false;
    noshow = false;
    hooks: Record<string, undefined | (HookEntry | null)[]> = {
        create: [],
        unhide: [],
        hide: [],
    };
    hookIds: Record<string, boolean> = {};
    downloads: Set<AbortableDownload> = new Set<AbortableDownload>();
    // 静止检测的上一稳定点；引导值 -1e4 保证首轮必判为“未静止”
    stable_x = 0;
    stable_y = 0;
    // ReturnType 形式兼容 DOM（number）与 Node（Timeout）两套定时器类型环境；
    // exactOptionalPropertyTypes 下显式 undefined 需在类型里声明
    showSoonStableTimer?: ReturnType<typeof setInterval> | undefined;
    className?: string;
    // 以下字段由 events/actions 等外域装配（legacy 同款分工）：
    // pending=下载记账、idNumber=跨弹窗编号（把手 id/预览槽位用）、
    // parentAnchor/mouseLeavingTime/stopPopupTimer=mouseout 域隐藏流
    pending: number | null = null;
    fuzz = 5;
    constrained = true;
    width = 0;
    height = 0;
    mainDiv!: HTMLDivElement;
    left?: number;
    top?: number;
    maxWidth?: number;
    pinned = false;
    private anchorY: number | null = null;
    // 未固定弹窗锚定在文档坐标。仅在显示或主动移动时更新约束视口的原点；
    // 内容重排、定时定位检查及页面滚动不应把弹窗拖到新的视口边缘。
    private viewportOriginX = 0;
    private viewportOriginY = 0;
    private viewportObserver?: ResizeObserver;
    private drag?: Drag;
    private disposeMenus?: () => void;
    private scrollBody!: HTMLDivElement;
    private heading!: HTMLDivElement;
    private toolbar!: HTMLDivElement;
    private pinButton!: HTMLButtonElement;
    // 预览管线装配的条目态（legacy navpopup.ts 39-40）：article=当前条目
    // （重定向跟随时被 loadPreviewFromRedir 换成目标）、originalArticle=首次
    // loadPreview 时的原始条目。类型层比 legacy 多并一个 null：events 域的
    // 模块增广（events.ts 的 declare module）已把该字段冻结为 Title | null，
    // 接口合并要求两侧同型（运行时无人赋 null，行为与 legacy 一致）
    article?: Title | null;
    originalArticle?: Title;
    idNumber?: number;
    parentAnchor?: HTMLAnchorElement | null;
    mouseLeavingTime?: number | null;
    // ReturnType 形式兼容 DOM（number）与 Node（Timeout）两套定时器类型环境
    stopPopupTimer?: ReturnType<typeof setInterval> | undefined;
    // 预览管线任务代次：每次 nonsimplePopupContent 重置 pending 时自增，
    // 防止上一轮渲染的过期回调误扣新渲染的 pending 计数
    taskGeneration = 0;
    // redirect-following state driven by preview pipeline（legacy 注释同义）：
    // redir=已跟随重定向次数、redirTarget=跟随后的目标——由 pipeline 域的
    // loadPreviewFromRedir 驱动
    redir = 0;
    redirTarget?: Title;

    constructor() {
        this.createMainDiv();
    }

    isVisible() {
        return this.visible;
    }

    reposition(x?: number | null, y?: number | null, noLimitHor?: boolean) {
        log(`reposition(${String(x)},${String(y)},${String(noLimitHor)})`);
        // null/undefined 表示该轴保持原值
        if (typeof x !== "undefined" && x !== null) {
            this.left = x;
        }
        if (typeof y !== "undefined" && y !== null) {
            this.top = y;
        }
        if (typeof this.left !== "undefined" && typeof this.top !== "undefined") {
            this.mainDiv.style.left = `${this.left}px`;
            this.mainDiv.style.top = `${this.top}px`;
        }
        if (!noLimitHor) {
            this.captureViewportOrigin();
            this.fitViewport();
        }
    }

    private captureViewportOrigin(): void {
        this.viewportOriginX = window.scrollX;
        this.viewportOriginY = window.scrollY;
    }

    // Coordinates are document-relative for a normal popup and viewport-relative
    // while pinned. Keep the original hover anchor separate from the clamped position.
    fitViewport = (): void => {
        if (!this.constrained || !this.visible || this.drag?.obj.dragging) {
            return;
        }
        const viewportWidth = document.documentElement.clientWidth || document.body.clientWidth;
        const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
        if (!viewportWidth || !viewportHeight) {
            return;
        }
        const margin = 8;
        const originX = this.pinned ? 0 : this.viewportOriginX;
        const originY = this.pinned ? 0 : this.viewportOriginY;
        // 优先以右浮动布局测量自然高度；仅在抬头发生裁剪时保留独立滚动列。
        const headingScrollTop = this.heading.scrollTop;
        this.mainDiv.classList.remove("popup-heading-scrolls");
        const width = Math.max(1, Math.min(this.maxWidth ?? 408, viewportWidth - 2 * margin));
        if (this.heading.childElementCount) {
            // 正文保留原有紧凑宽度，仅在导航标题需要空间时适当展开。
            this.mainDiv.style.width = "max-content";
            this.mainDiv.style.minWidth = `${width}px`;
            this.mainDiv.style.maxWidth = `${Math.max(width, Math.min(720, viewportWidth - 2 * margin))}px`;
        } else {
            this.mainDiv.style.width = `${width}px`;
            this.mainDiv.style.minWidth = "";
            this.mainDiv.style.maxWidth = "";
        }

        const anchor = this.anchorY === null ? null : Math.max(margin, Math.min(this.anchorY - originY, viewportHeight - margin));
        const below = anchor === null ? viewportHeight : viewportHeight - anchor - margin;
        const above = anchor === null ? 0 : anchor - margin;
        // 计算自然高度时计入正文和抬头中已被裁剪的内容。
        const naturalHeight = this.mainDiv.offsetHeight - this.scrollBody.clientHeight + this.scrollBody.scrollHeight
            - this.heading.clientHeight + this.heading.scrollHeight;
        const openAbove = anchor !== null && above > below && below < naturalHeight + 4;
        const space = anchor === null ? viewportHeight - 2 * margin : (openAbove ? above : below) - 4;
        this.mainDiv.style.setProperty("--popup-height-limit", `${Math.max(1, Math.min(Math.floor(viewportHeight * 0.68), space))}px`);
        const headingScrolls = this.heading.scrollHeight > this.heading.clientHeight;
        this.mainDiv.classList.toggle("popup-heading-scrolls", headingScrolls);
        if (headingScrolls) {
            this.heading.scrollTop = headingScrollTop;
        }
        this.updateDimensions();

        const x = (this.left ?? originX) - originX;
        const y = anchor === null ? (this.top ?? originY) - originY : openAbove ? anchor - this.height - 4 : anchor + 4;
        this.reposition(
            originX + Math.max(margin, Math.min(x, viewportWidth - this.width - margin)),
            originY + Math.max(margin, Math.min(y, viewportHeight - this.height - margin)),
            true,
        );
        positionPopupMenu(this.mainDiv);
    };

    private updatePinButton(): void {
        const label = this.pinned ? wgULS("取消固定", "取消固定") : wgULS("固定", "固定");
        this.pinButton.title = label;
        this.pinButton.setAttribute("aria-label", label);
        this.pinButton.setAttribute("aria-pressed", String(this.pinned));
    }

    togglePin(): void {
        const { left, top } = this.mainDiv.getBoundingClientRect();
        this.pinned = !this.pinned;
        this.anchorY = null;
        this.mouseLeavingTime = null;
        this.mainDiv.style.position = this.pinned ? "fixed" : "absolute";
        this.mainDiv.classList.toggle("popup-pinned", this.pinned);
        this.updatePinButton();
        this.reposition(left + (this.pinned ? 0 : window.scrollX), top + (this.pinned ? 0 : window.scrollY));
        this.raise();
    }

    private closeFromControl(): void {
        const restoreFocus = this.mainDiv.contains(document.activeElement);
        this.banish();
        if (restoreFocus && this.parentAnchor?.isConnected) {
            this.parentAnchor.focus({ preventScroll: true });
        }
    }

    raise() {
        this.mainDiv.style.zIndex = String(Navpopup.highest + 1);
        ++Navpopup.highest;
    }

    show() {
        if (this.noshow) {
            return;
        }
        this.reposition();
        this.raise();
        this.unhide();
    }

    showSoonIfStable(time: number) {
        log(`showSoonIfStable, time=${time}`);
        if (this.visible) {
            return;
        }
        // 重复调用时先停旧轮询：句柄被覆盖后旧 interval 再也无法清理，会按
        // delay/2 持续跑 reposition/show 并反复读布局（性能修复，见 semantic-notes）
        if (typeof this.showSoonStableTimer !== "undefined") {
            clearInterval(this.showSoonStableTimer);
        }
        this.noshow = false;
        this.stable_x = -1e4;
        this.stable_y = -1e4;
        this.showSoonStableTimer = setInterval(() => {
            log("stableShow called");
            const new_x = Navpopup.tracker.x ?? Number.NaN;
            const new_y = Navpopup.tracker.y ?? Number.NaN;
            const dx = this.stable_x - new_x;
            const dy = this.stable_y - new_y;
            // 上游 fuzz2=0 的写法，等价于 dx、dy 同时恰为 0（完全静止）；
            // tracker 无坐标时为 NaN，永不满足——与 legacy 一致
            if (dx * dx <= 0 && dy * dy <= 0) {
                log("mouse is stable");
                clearInterval(this.showSoonStableTimer);
                this.showSoonStableTimer = undefined;
                this.anchorY = new_y;
                this.reposition(new_x + 2, new_y + 2);
                this.show();
                return;
            }
            this.stable_x = new_x;
            this.stable_y = new_y;
        }, time / 2);
    }

    banish() {
        log("banish called");
        this.noshow = true;
        if (typeof this.showSoonStableTimer !== "undefined") {
            log("clearing showSoonStableTimer");
            clearInterval(this.showSoonStableTimer);
            this.showSoonStableTimer = undefined;
        }
        this.hide();
    }

    // 彻底回收：隐藏、停表、摘除主 div，供事件域的实例上限淘汰调用。
    // 事件域注册的 hide hook 同步移除本弹窗的 tracker hook。
    destroy() {
        ++this.taskGeneration;
        if (!this.noshow) {
            this.banish();
        }
        this.abortDownloads();
        if (typeof this.stopPopupTimer !== "undefined") {
            clearInterval(this.stopPopupTimer);
            this.stopPopupTimer = undefined;
        }
        this.disposeMenus?.();
        this.mainDiv.remove();
        this.hooks = { create: [], unhide: [], hide: [] };
        this.hookIds = {};
        this.parentAnchor = null;
    }

    runHooks(key: string, when?: string) {
        if (!this.hooks[key]) {
            return;
        }
        const keyHooks = this.hooks[key];
        const len = keyHooks.length;
        for (let i = 0; i < len; ++i) {
            const entry = keyHooks[i];
            if (entry && entry.when === when) {
                if (Reflect.apply(entry.hook, this, [])) {
                    if (entry.hookId) {
                        Reflect.deleteProperty(this.hookIds, entry.hookId);
                    }
                    // 槽位置 null 而非删除：保持其余 hook 的下标稳定（上游协议）
                    keyHooks[i] = null;
                }
            }
        }
    }

    addHook(hook: PopupHookFn, key: string, _when?: string, uid?: string) {
        const when = _when ?? "after";
        if (!this.hooks[key]) {
            return;
        }
        let hookId = null;
        if (uid) {
            hookId = [key, when, uid].join("|");
            if (this.hookIds[hookId]) {
                return;
            }
            this.hookIds[hookId] = true;
        }
        this.hooks[key].push({
            hook: hook,
            when: when,
            hookId: hookId,
        });
    }

    createMainDiv() {
        this.runHooks("create", "before");
        const mainDiv = document.createElement("div");
        mainDiv.onclick = () => {
            this.onclickHandler();
        };
        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- 空串在此取值链里等价于未设置（要回落默认前缀），?? 会改变该语义
        mainDiv.className = this.className ? this.className : "navpopup_maindiv";
        mainDiv.id = `${mainDiv.className}${this.uid}`;
        mainDiv.style.position = "absolute";
        mainDiv.style.display = "none";
        mainDiv.className = "navpopup";
        (mainDiv as NavpopupDiv).navpopup = this;
        this.disposeMenus?.();
        this.mainDiv = mainDiv;
        this.disposeMenus = bindPopupMenus(mainDiv);
        const toolbar = document.createElement("div");
        toolbar.className = "popup-controls";
        this.toolbar = toolbar;
        const makeButton = (label: string, iconPath: string, handler: () => void): HTMLButtonElement => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "cdx-button cdx-button--weight-quiet cdx-button--size-small cdx-button--icon-only";
            button.title = label;
            button.setAttribute("aria-label", label);
            const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            icon.setAttribute("viewBox", "0 0 20 20");
            icon.setAttribute("aria-hidden", "true");
            icon.setAttribute("focusable", "false");
            const path = document.createElementNS(icon.namespaceURI, "path");
            path.setAttribute("d", iconPath);
            icon.append(path);
            button.append(icon);
            button.addEventListener("click", handler);
            toolbar.append(button);
            return button;
        };
        this.pinButton = makeButton("", "M5 2h10v2h-1v5l2 2v2h-5v4l-1 2-1-2v-4H4v-2l2-2V4H5z", () => {
            this.togglePin();
        });
        this.updatePinButton();
        makeButton(wgULS("关闭", "關閉"), "M4 2.6 10 8.6 16 2.6 17.4 4 11.4 10 17.4 16 16 17.4 10 11.4 4 17.4 2.6 16 8.6 10 2.6 4z", () => {
            this.closeFromControl();
        });
        mainDiv.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !event.defaultPrevented) {
                event.preventDefault();
                event.stopPropagation();
                this.closeFromControl();
            }
        });
        this.heading = document.createElement("div");
        this.heading.className = "popup-heading";
        this.scrollBody = document.createElement("div");
        this.scrollBody.className = "popup-scroll-body";
        const header = document.createElement("div");
        header.className = "popup-header";
        header.append(toolbar, this.heading);
        mainDiv.append(header, this.scrollBody);
        document.body.appendChild(mainDiv);
        this.runHooks("create", "after");
    }

    onclickHandler() {
        this.raise();
    }

    makeDraggable(handleName?: string | null) {
        const drag = new Drag();
        if (!handleName) {
            // 无把手：仅 Shift 按下时才允许整弹窗拖拽；try/catch 是
            // 上游为读取 shiftKey 可能抛错的老浏览器保留的路径
            drag.startCondition = (e) => {
                try {
                    if (!e.shiftKey) {
                        return false;
                    }
                } catch {
                    return false;
                }
                return true;
            };
        }
        let dragHandle: HTMLElement | null = null;
        if (handleName) {
            dragHandle = document.getElementById(handleName);
        }
        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- 规则建议的 ??= 是 es2021 语法，产物门禁（acorn es2020）禁用
        if (!dragHandle) {
            dragHandle = this.mainDiv;
        }
        drag.endHook = (x, y) => {
            // 拖拽绕过了 mousemove 语义，置脏让 tracker 下次上报只清脏不跑 hooks
            Navpopup.tracker.dirty = true;
            this.anchorY = null;
            this.reposition(x, y);
        };
        drag.init(dragHandle, this.mainDiv);
        this.drag = drag;
    }

    hide() {
        this.runHooks("hide", "before");
        closePopupMenus(this.mainDiv);
        this.viewportObserver?.disconnect();
        window.removeEventListener("resize", this.fitViewport);
        this.pinned = false;
        this.anchorY = null;
        this.mainDiv.style.position = "absolute";
        this.mainDiv.classList.remove("popup-pinned");
        this.updatePinButton();
        this.abortDownloads();
        if (this.visible) {
            this.mainDiv.style.display = "none";
            this.visible = false;
        }
        this.runHooks("hide", "after");
    }

    unhide() {
        this.runHooks("unhide", "before");
        if (!this.visible) {
            this.mainDiv.style.display = "flex";
            this.visible = true;
            window.addEventListener("resize", this.fitViewport);
            this.captureViewportOrigin();
            if (!this.viewportObserver && typeof ResizeObserver !== "undefined") {
                this.viewportObserver = new ResizeObserver(this.fitViewport);
            }
            this.viewportObserver?.observe(this.mainDiv);
            this.fitViewport();
        }
        this.runHooks("unhide", "after");
    }

    setInnerHTML(html: string, structure?: unknown) {
        closePopupMenus(this.mainDiv);
        this.heading.replaceChildren();
        this.toolbar.querySelector(":scope > .popup_setup_menu")?.remove();
        this.scrollBody.innerHTML = html;
        const selector = structure === "menus" || structure === "shortmenus" ? ".popupTopLinks" : structure === "lite" ? ".popupTitle" : "";
        const slot = selector ? this.scrollBody.querySelector(`:scope > ${selector}`) : null;
        if (slot) {
            this.heading.append(slot);
        }
        this.mainDiv.classList.toggle("popup-adaptive", Boolean(slot));
        this.mainDiv.classList.remove("popup-heading-scrolls");
        this.heading.scrollTop = 0;
        this.scrollBody.scrollTop = 0;
    }

    moveSetupMenu(): void {
        const setup = this.heading.querySelector(".popup_setup_menu");
        if (setup) {
            this.toolbar.prepend(setup);
        }
    }

    updateDimensions() {
        this.width = parseInt(String(this.mainDiv.offsetWidth), 10);
        this.height = parseInt(String(this.mainDiv.offsetHeight), 10);
    }

    isWithin(x?: number, y?: number) {
        if (!this.visible) {
            return false;
        }
        this.updateDimensions();
        const fuzz = this.fuzz || 0;
        const left = this.left ?? Number.NaN;
        const top = this.top ?? Number.NaN;
        // 坐标先求值再比较：末项的 ?? 若留在表达式里，其右支会被
        // 前一项的 NaN 短路永远挡住（y 缺省时第三项必为 false）
        const xx = x ?? Number.NaN;
        const yy = y ?? Number.NaN;
        return xx + fuzz >= left && xx - fuzz <= left + this.width && yy + fuzz >= top && yy - fuzz <= top + this.height;
    }

    abortDownloads() {
        for (const d of this.downloads) {
            d.abort();
        }
        this.downloads.clear();
    }
}
