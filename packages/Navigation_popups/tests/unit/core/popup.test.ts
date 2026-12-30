// Navpopup 弹窗本体：div.navpopup 生命周期（id/类名/样式）、hooks 系统
// （create/unhide/hide × before/after、uid 去重、返回 true 注销）、定位与
// 右溢出收窄（-10000px 测宽、tooWide 一次性豁免）、层级置顶、静止检测
// showSoonIfStable、显示/隐藏/banish、下载中止集合。行为基准 =
// legacy navpopup.ts（commit 02c8dec）。jsdom 不做布局，几何量一律
// Reflect.defineProperty 钉值。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navpopup } from "#packages/Navigation_popups/src/core/popup.ts";
import { Mousetracker } from "#packages/Navigation_popups/src/core/mousetracker.ts";

const stubGeometry = (el: HTMLElement, width: number, height: number): void => {
    Reflect.defineProperty(el, "offsetWidth", { value: width, configurable: true });
    Reflect.defineProperty(el, "offsetHeight", { value: height, configurable: true });
};

const stubClientWidth = (width: number): void => {
    Reflect.defineProperty(document.body, "clientWidth", { value: width, configurable: true });
};

beforeEach(() => {
    vi.useFakeTimers();
    // 静态计数器与 tracker 是模块级状态，逐用例复位保证断言确定性
    Navpopup.uid = 0;
    Navpopup.highest = 1e3;
    Navpopup.tracker = new Mousetracker();
    // jsdom 的 clientWidth 恒 0 会让一切定位都“右溢出”，统一钉成宽视口
    stubClientWidth(1000);
});

afterEach(() => {
    for (const div of document.querySelectorAll<HTMLDivElement & { navpopup?: Navpopup }>(".navpopup")) {
        div.navpopup?.destroy();
    }
    document.body.innerHTML = "";
    Reflect.deleteProperty(document.body, "clientWidth");
    document.onmousemove = null;
    document.onmouseup = null;
    vi.useRealTimers();
});

describe("构造与主 div", () => {
    it("创建 div.navpopup：absolute、display none、id 前缀 navpopup_maindiv", () => {
        const navpop = new Navpopup();
        const div = document.body.querySelector<HTMLElement>("div.navpopup");
        expect(div).not.toBeNull();
        expect(div).toBe(navpop.mainDiv);
        expect(div?.id).toBe("navpopup_maindiv0");
        expect(div?.style.position).toBe("absolute");
        expect(div?.style.minWidth).toBe("");
        expect(div?.style.display).toBe("none");
        // DOM 侧反查弹窗对象的上游惯例
        expect((div as unknown as { navpopup: Navpopup }).navpopup).toBe(navpop);
        expect(navpop.visible).toBe(false);
        expect(navpop.noshow).toBe(false);
        expect(navpop.uid).toBe(0);
        expect(new Navpopup().uid).toBe(1);
        expect(navpop.fuzz).toBe(5);
        expect(navpop.constrained).toBe(true);
        expect(navpop.downloads).toEqual(new Set());
        expect(Object.keys(navpop.hooks)).toEqual(["create", "unhide", "hide"]);
    });

    it("className 覆盖时 id 用覆盖类名拼 uid（legacy 双 className 赋值语义）", () => {
        const navpop = new Navpopup();
        navpop.className = "customPopup";
        // 重调 createMainDiv：port 无 mainDiv 守卫，会再建一个 div 并改绑 this.mainDiv
        navpop.createMainDiv();
        expect(navpop.mainDiv.id).toBe("customPopup0");
        expect(navpop.mainDiv.className).toBe("navpopup");
        expect(document.body.querySelectorAll(".navpopup")).toHaveLength(2);
    });

    it("create hooks 在 createMainDiv 时以 before/after 顺序执行", () => {
        const navpop = new Navpopup();
        const order: string[] = [];
        navpop.addHook(() => {
            order.push("before");
            return false;
        }, "create", "before");
        navpop.addHook(() => {
            order.push("after");
            return false;
        }, "create", "after");
        navpop.createMainDiv();
        expect(order).toEqual(["before", "after"]);
    });
});

describe("hooks 系统", () => {
    it("addHook 默认 when=after，unhide/hide 按 before → 动作 → after 顺序执行", () => {
        const navpop = new Navpopup();
        let displayAtBefore = "";
        let displayAtAfter = "";
        navpop.addHook(() => {
            displayAtBefore = navpop.mainDiv.style.display;
            return false;
        }, "unhide", "before");
        navpop.addHook(() => {
            displayAtAfter = navpop.mainDiv.style.display;
            return false;
        }, "unhide");
        navpop.unhide();
        expect(displayAtBefore).toBe("none");
        expect(displayAtAfter).toBe("flex");

        let hideBefore = "";
        let hideAfter = "";
        navpop.addHook(() => {
            hideBefore = navpop.mainDiv.style.display;
            return false;
        }, "hide", "before");
        navpop.addHook(() => {
            hideAfter = navpop.mainDiv.style.display;
            return false;
        }, "hide", "after");
        navpop.hide();
        expect(hideBefore).toBe("flex");
        expect(hideAfter).toBe("none");
    });

    it("hook 以弹窗实例为 this 调用", () => {
        const navpop = new Navpopup();
        const seen: unknown[] = [];
        navpop.addHook(function (this: Navpopup) {
            seen.push(this);
            return false;
        }, "unhide", "after");
        navpop.unhide();
        expect(seen[0]).toBe(navpop);
    });

    it("返回 true 的 hook 自动注销（槽位置 null，后续不再执行）", () => {
        const navpop = new Navpopup();
        const once = vi.fn(() => true);
        const keep = vi.fn(() => false);
        navpop.addHook(once, "unhide", "after");
        navpop.addHook(keep, "unhide", "after");
        navpop.unhide();
        expect(once).toHaveBeenCalledTimes(1);
        expect(keep).toHaveBeenCalledTimes(1);
        navpop.unhide();
        expect(once).toHaveBeenCalledTimes(1);
        expect(keep).toHaveBeenCalledTimes(2);
    });

    it("uid 去重：同 (key, when, uid) 只注册一次", () => {
        const navpop = new Navpopup();
        const hook = vi.fn(() => false);
        navpop.addHook(hook, "hide", "after", "uid1");
        navpop.addHook(hook, "hide", "after", "uid1");
        expect(navpop.hookIds).toEqual({ "hide|after|uid1": true });
        navpop.hide();
        expect(hook).toHaveBeenCalledTimes(1);
    });

    it("同 uid 不同 when 视为不同 hook", () => {
        const navpop = new Navpopup();
        const hook = vi.fn(() => false);
        navpop.addHook(hook, "hide", "before", "uid1");
        navpop.addHook(hook, "hide", "after", "uid1");
        navpop.hide();
        expect(hook).toHaveBeenCalledTimes(2);
    });

    it("返回 true 注销后同 uid 可重新注册", () => {
        const navpop = new Navpopup();
        const once = vi.fn(() => true);
        navpop.addHook(once, "hide", "after", "u");
        navpop.hide();
        navpop.addHook(once, "hide", "after", "u");
        navpop.hide();
        expect(once).toHaveBeenCalledTimes(2);
    });

    it("未注册的 hook key 被忽略（addHook 与 runHooks 都不炸）", () => {
        const navpop = new Navpopup();
        const hook = vi.fn(() => true);
        navpop.addHook(hook, "bogus");
        expect(Object.keys(navpop.hooks)).toEqual(["create", "unhide", "hide"]);
        expect(() => {
            navpop.runHooks("bogus", "after");
        }).not.toThrow();
        expect(hook).not.toHaveBeenCalled();
    });

    it("runHooks 只执行匹配 when 的 hook", () => {
        const navpop = new Navpopup();
        const before = vi.fn(() => false);
        const after = vi.fn(() => false);
        navpop.addHook(before, "hide", "before");
        navpop.addHook(after, "hide", "after");
        navpop.runHooks("hide", "before");
        expect(before).toHaveBeenCalledTimes(1);
        expect(after).not.toHaveBeenCalled();
    });
});

describe("reposition 与视口适配", () => {
    it("隐藏时记住坐标；显示后限制在视口内", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        navpop.reposition(800, 20);
        expect(navpop.left).toBe(800);
        navpop.unhide();
        expect(navpop.left).toBe(692);
        expect(navpop.top).toBe(20);
    });

    it("x/y 传 null 表示保留旧值", () => {
        const navpop = new Navpopup();
        navpop.reposition(800, 20);
        navpop.reposition(null, 30);
        expect(navpop.left).toBe(800);
        expect(navpop.top).toBe(30);
    });

    it("窄视口重算宽度，不再保留 tooWide 豁免", () => {
        const navpop = new Navpopup();
        stubClientWidth(320);
        stubGeometry(navpop.mainDiv, 304, 100);
        navpop.maxWidth = 408;
        navpop.reposition(150, 100);
        navpop.unhide();
        expect(navpop.mainDiv.style.width).toBe("304px");
        expect(navpop.left).toBe(8);
        stubClientWidth(1000);
        navpop.fitViewport();
        expect(navpop.mainDiv.style.width).toBe("408px");
    });

    it("主导航驱动宽度，窄屏限制上限并可恢复固定宽度", () => {
        const navpop = new Navpopup();
        navpop.maxWidth = 408;
        navpop.setInnerHTML('<div class="popupTopLinks">navigation</div><div class="popupPreview">preview</div>', "menus");
        stubGeometry(navpop.mainDiv, 500, 100);
        navpop.unhide();
        expect(navpop.mainDiv.style.width).toBe("max-content");
        expect(navpop.mainDiv.style.minWidth).toBe("408px");
        expect(navpop.mainDiv.style.maxWidth).toBe("720px");
        stubClientWidth(320);
        navpop.fitViewport();
        expect(navpop.mainDiv.style.minWidth).toBe("304px");
        expect(navpop.mainDiv.style.maxWidth).toBe("304px");
        navpop.setInnerHTML("<b>replacement</b>", "original");
        navpop.fitViewport();
        expect(navpop.mainDiv.style.minWidth).toBe("");
        expect(navpop.mainDiv.style.maxWidth).toBe("");
        expect(navpop.mainDiv.style.width).toBe("304px");
    });

    it("靠近底部时向上展开", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        Navpopup.tracker.x = 300;
        Navpopup.tracker.y = window.innerHeight - 20;
        navpop.showSoonIfStable(200);
        vi.advanceTimersByTime(200);
        expect(navpop.top).toBe(window.innerHeight - 124);
        expect(parseInt(navpop.mainDiv.style.getPropertyValue("--popup-height-limit"), 10)).toBeLessThanOrEqual(window.innerHeight * 0.68);
    });

    it("抬头已裁剪时仍计入完整高度，底部空间不足则向上展开", () => {
        vi.stubGlobal("innerHeight", 300);
        const navpop = new Navpopup();
        navpop.setInnerHTML('<div class="popupTopLinks">navigation</div><div class="popupPreview">preview</div>', "menus");
        const heading = navpop.mainDiv.querySelector(".popup-heading");
        Reflect.defineProperty(heading as HTMLElement, "clientHeight", { value: 20 });
        Reflect.defineProperty(heading as HTMLElement, "scrollHeight", { value: 200, configurable: true });
        stubGeometry(navpop.mainDiv, 300, 60);
        Navpopup.tracker.x = 300;
        Navpopup.tracker.y = 200;
        navpop.showSoonIfStable(200);
        vi.advanceTimersByTime(200);
        expect(navpop.top).toBe(136);
        expect(navpop.mainDiv.style.getPropertyValue("--popup-height-limit")).toBe("188px");
        expect(navpop.mainDiv.classList.contains("popup-heading-scrolls")).toBe(true);
        (heading as HTMLElement).scrollTop = 70;
        navpop.fitViewport();
        expect((heading as HTMLElement).scrollTop).toBe(70);
        Reflect.defineProperty(heading as HTMLElement, "scrollHeight", { value: 20 });
        navpop.fitViewport();
        expect(navpop.mainDiv.classList.contains("popup-heading-scrolls")).toBe(false);
    });

    it("普通弹窗在页面横纵滚动和轮询后仍锚定原文档位置", () => {
        vi.stubGlobal("scrollX", 100);
        vi.stubGlobal("scrollY", 200);
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        Navpopup.tracker.x = 400;
        Navpopup.tracker.y = 300;
        navpop.showSoonIfStable(200);
        vi.advanceTimersByTime(200);
        expect([navpop.left, navpop.top]).toEqual([402, 304]);
        vi.stubGlobal("scrollX", 600);
        vi.stubGlobal("scrollY", 1000);
        window.dispatchEvent(new Event("scroll"));
        navpop.fitViewport();
        expect([navpop.left, navpop.top]).toEqual([402, 304]);
        stubClientWidth(320);
        window.dispatchEvent(new Event("resize"));
        expect(navpop.mainDiv.style.width).toBe("304px");
        expect(navpop.left).toBe(112);
        expect(navpop.top).toBe(304);
    });

    it("拖拽完成后页面滚动不再牵引弹窗", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        navpop.reposition(100, 100);
        navpop.unhide();
        navpop.makeDraggable();
        navpop.mainDiv.dispatchEvent(new MouseEvent("mousedown", { shiftKey: true, clientX: 100, clientY: 100 }));
        document.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, clientY: 140 }));
        document.dispatchEvent(new MouseEvent("mouseup"));
        vi.stubGlobal("scrollX", 500);
        vi.stubGlobal("scrollY", 800);
        navpop.fitViewport();
        expect([navpop.left, navpop.top]).toEqual([160, 140]);
    });

    it("固定时保留视口坐标，取消固定时以当前文档位置重新锚定", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        navpop.reposition(100, 100);
        navpop.unhide();
        vi.spyOn(navpop.mainDiv, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 300, 100));
        navpop.togglePin();
        vi.stubGlobal("scrollX", 500);
        vi.stubGlobal("scrollY", 800);
        navpop.fitViewport();
        expect([navpop.left, navpop.top]).toEqual([100, 100]);
        navpop.togglePin();
        expect([navpop.left, navpop.top]).toEqual([600, 900]);
        vi.stubGlobal("scrollX", 900);
        vi.stubGlobal("scrollY", 1500);
        navpop.fitViewport();
        expect([navpop.left, navpop.top]).toEqual([600, 900]);
    });

    it("constrained=false 时不限制坐标和宽度", () => {
        const navpop = new Navpopup();
        navpop.constrained = false;
        navpop.reposition(800, 20);
        navpop.unhide();
        expect(navpop.mainDiv.style.left).toBe("800px");
        expect(navpop.mainDiv.style.width).toBe("");
    });

    it("键盘 Esc 关闭，已处理的菜单 Esc 和其他按键不关闭", () => {
        const navpop = new Navpopup();
        navpop.unhide();
        navpop.mainDiv.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
        const consumed = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
        consumed.preventDefault();
        navpop.mainDiv.dispatchEvent(consumed);
        expect(navpop.visible).toBe(true);
        navpop.mainDiv.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
        expect(navpop.visible).toBe(false);
    });

    it("内容重排观察仅在显示时启用，隐藏时释放", () => {
        const observe = vi.fn();
        const disconnect = vi.fn();
        class TestObserver {
            observe = observe;
            disconnect = disconnect;
        }
        vi.stubGlobal("ResizeObserver", TestObserver);
        const navpop = new Navpopup();
        navpop.unhide();
        expect(observe).toHaveBeenCalledWith(navpop.mainDiv);
        navpop.hide();
        expect(disconnect).toHaveBeenCalledTimes(1);
        navpop.unhide();
        expect(observe).toHaveBeenCalledTimes(2);
        navpop.destroy();
        vi.unstubAllGlobals();
    });

    it("固定、取消固定、关闭并恢复原链接焦点", () => {
        const navpop = new Navpopup();
        const anchor = document.createElement("a");
        anchor.href = "#test";
        document.body.append(anchor);
        navpop.parentAnchor = anchor;
        navpop.unhide();
        const buttons = navpop.mainDiv.querySelectorAll("button");
        expect(buttons[0].getAttribute("aria-label")).toBe("固定");
        expect(buttons[1].getAttribute("aria-label")).toBe("关闭");
        expect(buttons[0].querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
        buttons[0].click();
        expect(navpop.pinned).toBe(true);
        expect(buttons[0].getAttribute("aria-label")).toBe("取消固定");
        expect(navpop.mainDiv.style.position).toBe("fixed");
        expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
        buttons[0].click();
        expect(navpop.pinned).toBe(false);
        expect(navpop.mainDiv.style.position).toBe("absolute");
        buttons[0].click();
        buttons[1].focus();
        buttons[1].click();
        expect(navpop.visible).toBe(false);
        expect(navpop.pinned).toBe(false);
        expect(document.activeElement).toBe(anchor);
        navpop.destroy();
    });
});

describe("层级与点击置顶", () => {
    it("raise 递增静态 highest，从 1000 起", () => {
        const navpop = new Navpopup();
        navpop.raise();
        expect(navpop.mainDiv.style.zIndex).toBe("1001");
        expect(Navpopup.highest).toBe(1001);
        navpop.raise();
        expect(navpop.mainDiv.style.zIndex).toBe("1002");
    });

    it("点击主 div 置顶", () => {
        const navpop = new Navpopup();
        navpop.mainDiv.dispatchEvent(new MouseEvent("click"));
        expect(navpop.mainDiv.style.zIndex).toBe("1001");
    });
});

describe("show / showSoonIfStable / banish", () => {
    it("show：重定位 + 置顶 + 显示", () => {
        const navpop = new Navpopup();
        navpop.show();
        expect(navpop.visible).toBe(true);
        expect(navpop.mainDiv.style.display).toBe("flex");
        expect(navpop.mainDiv.style.zIndex).toBe("1001");
    });

    it("noshow 置位时 show 无效", () => {
        const navpop = new Navpopup();
        navpop.banish();
        navpop.show();
        expect(navpop.visible).toBe(false);
        expect(navpop.mainDiv.style.display).toBe("none");
    });

    it("已可见时 showSoonIfStable 不起定时器", () => {
        const navpop = new Navpopup();
        navpop.show();
        navpop.showSoonIfStable(200);
        expect(navpop.showSoonStableTimer).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("鼠标静止后按 delay/2 轮询显示（坐标 +2 偏移）", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        Navpopup.tracker.x = 5;
        Navpopup.tracker.y = 7;
        navpop.showSoonIfStable(200);
        expect(vi.getTimerCount()).toBe(1);
        // 第 1 拍：与引导值 -1e4 不等，仅记录稳定点
        vi.advanceTimersByTime(100);
        expect(navpop.visible).toBe(false);
        // 第 2 拍：完全静止 → 显示并清理定时器
        vi.advanceTimersByTime(100);
        expect(navpop.visible).toBe(true);
        expect(navpop.left).toBe(8);
        expect(navpop.top).toBe(12);
        expect(navpop.mainDiv.style.display).toBe("flex");
        expect(vi.getTimerCount()).toBe(0);
    });

    it("tracker 尚无坐标（NaN 稳定点）时永不显示", () => {
        const navpop = new Navpopup();
        navpop.showSoonIfStable(200);
        vi.advanceTimersByTime(2000);
        expect(navpop.visible).toBe(false);
    });

    it("showSoonIfStable 复位 noshow（banish 后仍可再弹出）", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        navpop.banish();
        Navpopup.tracker.x = 1;
        Navpopup.tracker.y = 1;
        navpop.showSoonIfStable(200);
        vi.advanceTimersByTime(200);
        expect(navpop.visible).toBe(true);
    });

    it("banish：置 noshow、清静止定时器并隐藏", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        navpop.showSoonIfStable(200);
        navpop.unhide();
        navpop.banish();
        expect(navpop.noshow).toBe(true);
        expect(navpop.visible).toBe(false);
        expect(navpop.mainDiv.style.display).toBe("none");
        expect(vi.getTimerCount()).toBe(0);
    });

    it("banish 在无静止定时器时也可直接调用", () => {
        const navpop = new Navpopup();
        expect(() => {
            navpop.banish();
        }).not.toThrow();
    });

    it("重复调用 showSoonIfStable 先清旧定时器，只保留一个", () => {
        const navpop = new Navpopup();
        navpop.showSoonIfStable(200);
        expect(vi.getTimerCount()).toBe(1);
        // 覆盖之前的句柄不会停掉旧 interval（修复前的泄漏点），修复后应只剩一个
        navpop.showSoonIfStable(200);
        expect(vi.getTimerCount()).toBe(1);
    });

    it("destroy：中止下载、停表、摘除主 div 并清空 hooks", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        const hideHook = vi.fn(() => false);
        navpop.addHook(hideHook, "hide", "before");
        navpop.showSoonIfStable(200);
        navpop.stopPopupTimer = setInterval(() => {
            /* noop */
        }, 500);
        const download = { abort: vi.fn() };
        navpop.downloads.add(download);
        const genBefore = navpop.taskGeneration;
        navpop.destroy();
        expect(navpop.taskGeneration).toBeGreaterThan(genBefore);
        expect(download.abort).toHaveBeenCalledTimes(1);
        expect(navpop.downloads.size).toBe(0);
        expect(hideHook).toHaveBeenCalledTimes(1);
        expect(document.body.querySelector("div.navpopup")).toBeNull();
        expect(navpop.hooks.hide).toEqual([]);
        expect(navpop.parentAnchor).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("destroy：无 stopPopupTimer 时也可直接回收", () => {
        const navpop = new Navpopup();
        expect(() => {
            navpop.destroy();
        }).not.toThrow();
        expect(document.body.querySelector("div.navpopup")).toBeNull();
    });

    it("destroy：已 banish 的弹窗不重复触发 hide hooks，但仍中止后续新增下载", () => {
        const navpop = new Navpopup();
        const hideHook = vi.fn(() => false);
        navpop.addHook(hideHook, "hide", "before");
        navpop.banish();
        expect(hideHook).toHaveBeenCalledTimes(1);
        const lateDownload = { abort: vi.fn() };
        navpop.downloads.add(lateDownload);
        navpop.destroy();
        expect(hideHook).toHaveBeenCalledTimes(1);
        expect(lateDownload.abort).toHaveBeenCalledTimes(1);
        expect(navpop.downloads.size).toBe(0);
    });
});

describe("hide / unhide / 下载中止集合", () => {
    it("hide：before/after hooks、不可见化；从未显示时 display 不动", () => {
        const navpop = new Navpopup();
        const before = vi.fn(() => false);
        const after = vi.fn(() => false);
        navpop.addHook(before, "hide", "before");
        navpop.addHook(after, "hide", "after");
        navpop.hide();
        expect(before).toHaveBeenCalledTimes(1);
        expect(after).toHaveBeenCalledTimes(1);
        expect(navpop.mainDiv.style.display).toBe("none");
    });

    it("hide 逐个中止在途下载并清空集合，重复 hide 不再中止", () => {
        const navpop = new Navpopup();
        const d1 = { abort: vi.fn() };
        const d2 = { abort: vi.fn() };
        navpop.downloads.add(d1);
        navpop.downloads.add(d2);
        navpop.hide();
        expect(d1.abort).toHaveBeenCalledTimes(1);
        expect(d2.abort).toHaveBeenCalledTimes(1);
        expect(navpop.downloads.size).toBe(0);
        navpop.hide();
        expect(d1.abort).toHaveBeenCalledTimes(1);
    });

    it("banish 经 hide 同样中止在途下载", () => {
        const navpop = new Navpopup();
        const d = { abort: vi.fn() };
        navpop.downloads.add(d);
        navpop.banish();
        expect(d.abort).toHaveBeenCalledTimes(1);
    });

    it("unhide 显示；再次 unhide 不重复改 display 但 hooks 仍执行", () => {
        const navpop = new Navpopup();
        const hook = vi.fn(() => false);
        navpop.addHook(hook, "unhide", "after");
        navpop.unhide();
        navpop.unhide();
        expect(hook).toHaveBeenCalledTimes(2);
        expect(navpop.mainDiv.style.display).toBe("flex");
    });

    it("isVisible 反映可见态", () => {
        const navpop = new Navpopup();
        expect(navpop.isVisible()).toBe(false);
        navpop.unhide();
        expect(navpop.isVisible()).toBe(true);
    });
});

describe("isWithin 与尺寸", () => {
    it("不可见时恒 false", () => {
        const navpop = new Navpopup();
        navpop.left = 100;
        navpop.top = 50;
        expect(navpop.isWithin(105, 55)).toBe(false);
    });

    it("fuzz=5 容差内的命中判定", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.left = 100;
        navpop.top = 50;
        navpop.unhide();
        expect(navpop.isWithin(105, 55)).toBe(true);
        // 距左缘 4px，在 fuzz 容差内
        expect(navpop.isWithin(96, 55)).toBe(true);
        // 超出右缘
        expect(navpop.isWithin(310, 55)).toBe(false);
        // 超出下缘
        expect(navpop.isWithin(105, 160)).toBe(false);
    });

    it("fuzz 覆写为 0 后无容差", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.left = 100;
        navpop.top = 50;
        navpop.fuzz = 0;
        navpop.unhide();
        expect(navpop.isWithin(96, 55)).toBe(false);
    });

    it("无坐标参数且弹窗未定位（left/top 均 NaN）返回 false", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.constrained = false;
        navpop.unhide();
        expect(navpop.isWithin()).toBe(false);
    });

    it("仅 y 缺省（x 轴命中后 y 走 NaN 比较）返回 false", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 200, 100);
        navpop.left = 100;
        navpop.top = 50;
        navpop.unhide();
        expect(navpop.isWithin(105)).toBe(false);
    });

    it("updateDimensions 读 offset 尺寸", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 123, 45);
        navpop.updateDimensions();
        expect(navpop.width).toBe(123);
        expect(navpop.height).toBe(45);
    });

    it.each(["menus", "shortmenus", "lite", "original"])("布局 %s 只移动主导航或标题槽", (structure) => {
        const navpop = new Navpopup();
        navpop.setInnerHTML('<div class="popupTopLinks">navigation<div class="popup_drop popup_setup_menu">settings</div></div><div class="popupTitle">title</div><div class="popupRedirTopLinks">redirect</div>', structure);
        navpop.moveSetupMenu();
        const heading = navpop.mainDiv.querySelector(".popup-heading");
        const body = navpop.mainDiv.querySelector(".popup-scroll-body");
        const header = navpop.mainDiv.querySelector(".popup-header");
        expect(header?.contains(heading)).toBe(true);
        expect(header?.querySelector(".popup-controls")).not.toBeNull();
        expect(header?.contains(body)).toBe(false);
        const menuLayout = structure === "menus" || structure === "shortmenus";
        expect(heading?.querySelector(".popupTopLinks") !== null).toBe(menuLayout);
        expect(heading?.querySelector(".popupTitle") !== null).toBe(structure === "lite");
        expect(body?.querySelector(".popupRedirTopLinks")).not.toBeNull();
        expect(navpop.mainDiv.querySelector(".popup-controls .popup_setup_menu") !== null).toBe(menuLayout);
        navpop.setInnerHTML("<b>new</b>", structure);
        navpop.moveSetupMenu();
        expect(navpop.mainDiv.querySelector(".popup-controls .popup_setup_menu")).toBeNull();
        expect(heading?.childElementCount).toBe(0);
        expect(navpop.mainDiv.classList.contains("popup-adaptive")).toBe(false);
    });

    it("setInnerHTML 写主 div", () => {
        const navpop = new Navpopup();
        navpop.setInnerHTML("<b>hi</b>");
        expect(navpop.mainDiv.querySelector(".popup-scroll-body")?.innerHTML).toBe("<b>hi</b>");
    });
});

describe("makeDraggable", () => {
    it("无 handle：需 Shift 才开始拖，拖完标记 tracker.dirty 并 reposition", () => {
        const navpop = new Navpopup();
        navpop.makeDraggable();
        expect(navpop.mainDiv.onmousedown).toBeTypeOf("function");
        expect(navpop.mainDiv.style.left).toBe("0px");

        // 无 Shift 的 mousedown 不接管
        navpop.mainDiv.dispatchEvent(new MouseEvent("mousedown", { shiftKey: false, clientX: 10, clientY: 10 }));
        expect(document.onmousemove).toBeNull();

        // Shift + mousedown 接管 document 的 DOM0 事件
        navpop.mainDiv.dispatchEvent(new MouseEvent("mousedown", { shiftKey: true, clientX: 100, clientY: 100 }));
        expect(document.onmousemove).toBeTypeOf("function");

        document.dispatchEvent(new MouseEvent("mousemove", { clientX: 130, clientY: 110 }));
        expect(navpop.mainDiv.style.left).toBe("30px");
        expect(navpop.mainDiv.style.top).toBe("10px");

        Navpopup.tracker.dirty = false;
        document.dispatchEvent(new MouseEvent("mouseup"));
        expect(Navpopup.tracker.dirty).toBe(true);
        expect(navpop.left).toBe(30);
        expect(navpop.top).toBe(10);
        expect(document.onmousemove).toBeNull();
    });

    it("拖拽进行中视口检查不会写回旧坐标", () => {
        const navpop = new Navpopup();
        stubGeometry(navpop.mainDiv, 300, 100);
        navpop.reposition(100, 100);
        navpop.unhide();
        navpop.makeDraggable();
        navpop.mainDiv.dispatchEvent(new MouseEvent("mousedown", { shiftKey: true, clientX: 100, clientY: 100 }));
        document.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, clientY: 140 }));
        navpop.fitViewport();
        expect(navpop.mainDiv.style.left).toBe("160px");
        expect(navpop.mainDiv.style.top).toBe("140px");
        document.dispatchEvent(new MouseEvent("mouseup"));
        expect(navpop.left).toBe(160);
        expect(navpop.top).toBe(140);
        expect(navpop.mainDiv.style.left).toBe("160px");
    });

    it("无 handle：事件 shiftKey 读取抛错时按不满足条件处理（legacy try/catch）", () => {
        const navpop = new Navpopup();
        navpop.makeDraggable();
        const hostile = {
            clientX: 5,
            clientY: 5,
            get shiftKey(): boolean {
                throw new Error("boom");
            },
        } as unknown as MouseEvent;
        const onmousedown = navpop.mainDiv.onmousedown;
        expect(onmousedown).toBeTypeOf("function");
        expect(() => {
            if (onmousedown) {
                Reflect.apply(onmousedown, navpop.mainDiv, [hostile]);
            }
        }).not.toThrow();
        expect(document.onmousemove).toBeNull();
    });

    it("指定 handle id：把手接管 mousedown，主 div 不接管", () => {
        const navpop = new Navpopup();
        const handle = document.createElement("div");
        handle.id = "myHandle";
        document.body.appendChild(handle);
        navpop.makeDraggable("myHandle");
        expect(handle.onmousedown).toBeTypeOf("function");
        expect(navpop.mainDiv.onmousedown).toBeNull();
    });

    it("handle id 不存在时回落到主 div", () => {
        const navpop = new Navpopup();
        navpop.makeDraggable("noSuchHandle");
        expect(navpop.mainDiv.onmousedown).toBeTypeOf("function");
    });
});

describe("静态装配", () => {
    it("Navpopup.tracker 是共享的 Mousetracker 实例", () => {
        expect(Navpopup.tracker).toBeInstanceOf(Mousetracker);
        const a = new Navpopup();
        const b = new Navpopup();
        expect(a.constructor).toBe(b.constructor);
        // 静态成员经由类访问，两实例共享同一 tracker
        expect(Navpopup.tracker.hooks).toEqual(new Set());
    });
});
