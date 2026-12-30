import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeContent, clearViews } from "#packages/Navigation_popups/src/core/content.ts";
import { bindPopupMenus, closePopupMenus, positionPopupMenu } from "#packages/Navigation_popups/src/core/menu.ts";
import { assume } from "#packages/Navigation_popups/src/core/tools.ts";

let root: HTMLElement;
let dispose: () => void;
const buttonHTML = (id: string, items = '<li><a href="#one">One</a></li><li><a href="#two">Two</a></li>') =>
    `<div class="popup_drop"><button id="${id}" class="popup_menu_trigger" aria-expanded="false">Menu</button>
    <ul class="popup_menu">${items}</ul></div>`
;
const find = (selector: string): HTMLElement => assume(root.querySelector<HTMLElement>(selector));
const menuOf = (trigger: HTMLElement): HTMLElement => assume(trigger.closest(".popup_drop")?.querySelector<HTMLElement>("ul"));
const isOpen = (trigger: HTMLElement): boolean => menuOf(trigger).hasAttribute("data-popup-open");
const mouse = (target: Node, type: string, relatedTarget?: EventTarget | null): void => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: relatedTarget ?? null }));
};
const key = (target: HTMLElement, code: string): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: code });
    target.dispatchEvent(event);
    return event;
};

beforeEach(() => {
    root = document.createElement("div");
    root.className = "navpopup";
    root.innerHTML = `${buttonHTML("a") + buttonHTML("b")
    }<div class="popup_drop"><span class="popup_mainlink"><a id="c" href="#page">Page</a></span><ul class="popup_menu"><li><a href="#edit">Edit</a></li></ul></div>`
    + `<span id="plain">Plain</span><div class="popup_drop"><span id="incomplete">Incomplete</span></div>${
        buttonHTML("empty", "")}`;
    document.body.append(root);
    dispose = bindPopupMenus(root);
    Reflect.defineProperty(document.documentElement, "clientWidth", { value: 500, configurable: true });
    Reflect.defineProperty(document.documentElement, "clientHeight", { value: 400, configurable: true });
});

afterEach(() => {
    dispose();
    document.body.replaceChildren();
    Reflect.deleteProperty(document.documentElement, "clientWidth");
    Reflect.deleteProperty(document.documentElement, "clientHeight");
});

describe("弹窗菜单交互", () => {
    it("悬停、切换菜单与离开，保留固定 class 名", () => {
        const a = find("#a");
        const b = find("#b");
        mouse(find("#plain"), "mouseover");
        mouse(assume(find("#plain").firstChild), "mouseover");
        mouse(find("#incomplete"), "mouseover");
        mouse(a, "mouseover");
        expect(isOpen(a)).toBe(true);
        expect(a.getAttribute("aria-expanded")).toBe("true");
        expect(menuOf(a).className).toBe("popup_menu");
        mouse(a, "mouseout", menuOf(a));
        expect(isOpen(a)).toBe(true);
        mouse(b, "mouseover");
        expect(isOpen(a)).toBe(false);
        expect(isOpen(b)).toBe(true);
        mouse(b, "mouseout");
        expect(isOpen(b)).toBe(false);
        mouse(a, "mouseover");
        key(document.body, "x");
        expect(isOpen(a)).toBe(true);
        key(document.body, "Escape");
        expect(isOpen(a)).toBe(false);
    });

    it("点击锁定；移开鼠标不会关闭，重复点击、菜单链接及外部事件可关闭", () => {
        const a = find("#a");
        const b = find("#b");
        mouse(a, "mouseover");
        a.click();
        mouse(a, "mouseout");
        mouse(b, "mouseover");
        expect(isOpen(a)).toBe(true);
        expect(isOpen(b)).toBe(false);
        a.click();
        expect(isOpen(a)).toBe(false);
        b.click();
        const item = assume(menuOf(b).querySelector("a"));
        mouse(item, "pointerdown");
        expect(isOpen(b)).toBe(true);
        item.click();
        expect(isOpen(b)).toBe(false);
        b.click();
        mouse(document.body, "pointerdown");
        expect(isOpen(b)).toBe(false);
    });

    it("键盘可访问全部菜单项，Esc 关闭并恢复焦点", () => {
        const a = find("#a");
        a.focus();
        const [first, second] = menuOf(a).querySelectorAll("a");
        expect(isOpen(a)).toBe(true);
        expect(key(a, "ArrowDown").defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(first);
        key(assume(first), "ArrowDown");
        expect(document.activeElement).toBe(second);
        key(assume(second), "ArrowDown");
        expect(document.activeElement).toBe(first);
        key(assume(first), "ArrowUp");
        expect(document.activeElement).toBe(second);
        key(assume(second), "Home");
        expect(document.activeElement).toBe(first);
        key(assume(first), "End");
        expect(document.activeElement).toBe(second);
        const closePopup = vi.fn();
        root.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                closePopup();
            }
        });
        expect(key(assume(second), "Escape").defaultPrevented).toBe(true);
        expect(closePopup).not.toHaveBeenCalled();
        expect(isOpen(a)).toBe(false);
        expect(document.activeElement).toBe(a);
        key(a, "ArrowUp");
        expect(document.activeElement).toBe(second);
        key(assume(second), "Escape");
        expect(key(a, "Escape").defaultPrevented).toBe(false);
        expect(closePopup).toHaveBeenCalledOnce();
    });

    it("键盘焦点优先，Tab 离开菜单时关闭", () => {
        const a = find("#a");
        const b = find("#b");
        a.focus();
        mouse(b, "mouseover");
        mouse(a, "mouseout");
        expect(isOpen(a)).toBe(true);
        expect(isOpen(b)).toBe(false);
        b.focus();
        expect(isOpen(a)).toBe(false);
        expect(isOpen(b)).toBe(true);
        const outside = document.createElement("button");
        document.body.append(outside);
        outside.focus();
        expect(isOpen(b)).toBe(false);
    });

    it("主链接回退布局保留原生点击，空菜单也可安全打开", () => {
        const c = find("#c");
        mouse(c, "mouseover");
        expect(isOpen(assume(c.parentElement))).toBe(true);
        const click = new MouseEvent("click", { bubbles: true, cancelable: true });
        c.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(false);
        key(c, "ArrowDown");
        expect(document.activeElement).toBe(root.querySelector('a[href="#edit"]'));
        key(assume(document.activeElement as HTMLElement), "Escape");
        expect(key(find("#empty"), "ArrowDown").defaultPrevented).toBe(true);
        expect(key(find("#empty"), "x").defaultPrevented).toBe(false);
        expect(key(find("#plain"), "ArrowDown").defaultPrevented).toBe(false);
    });

    it("菜单靠近视口下缘向上展开，并限制宽度与高度", () => {
        const a = find("#a");
        const menu = menuOf(a);
        const rect = vi.spyOn(a, "getBoundingClientRect").mockReturnValue(new DOMRect(450, 340, 40, 30));
        Reflect.defineProperty(menu, "offsetWidth", { value: 150 });
        Reflect.defineProperty(menu, "offsetHeight", { value: 200 });
        Reflect.defineProperty(menu, "clientHeight", { value: 198 });
        Reflect.defineProperty(menu, "scrollHeight", { value: 400 });
        a.click();
        expect(menu.style.left).toBe("342px");
        expect(menu.style.top).toBe("140px");
        expect(menu.style.maxHeight).toBe("332px");
        rect.mockReturnValue(new DOMRect(2, 10, 60, 30));
        window.dispatchEvent(new Event("resize"));
        expect(menu.style.left).toBe("8px");
        expect(menu.style.top).toBe("40px");
        expect(menu.style.maxHeight).toBe("352px");
        a.style.direction = "rtl";
        rect.mockReturnValue(new DOMRect(210, 10, 40, 30));
        positionPopupMenu(root);
        expect(menu.style.left).toBe("100px");
        // 触发器被弹窗内部滚动容器裁剪后，菜单收起。
        const body = document.createElement("div");
        body.className = "popup-scroll-body";
        root.append(body);
        body.append(assume(a.parentElement));
        vi.spyOn(body, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 60, 450, 200));
        positionPopupMenu(root);
        expect(isOpen(a)).toBe(false);
    });

    it("隐藏、异步替换及销毁时清理菜单与监听", async () => {
        const a = find("#a");
        a.click();
        closePopupMenus(root);
        expect(isOpen(a)).toBe(false);
        positionPopupMenu(root);
        a.click();
        menuOf(a).remove();
        await Promise.resolve();
        expect(a.getAttribute("aria-expanded")).toBe("false");
        mouse(a, "mouseover");
        const b = find("#b");
        b.click();
        dispose();
        expect(isOpen(b)).toBe(false);
        b.click();
        mouse(b, "mouseover");
        expect(isOpen(b)).toBe(false);
        closePopupMenus(root);
        positionPopupMenu(root);
    });
});

it("Vue 导航保留主链接入口、复合行、分隔线和快捷键", () => {
    const host = document.createElement("div");
    root.append(host);
    writeContent(host, "popupTopLinks", '<div class="popup_drop"><span class="popup_mainlink"><a href="#title">标题</a></span><ul class="popup_menu"><li class="popup_menu_row"><a href="#history" popupkey="h">历史</a> | <a href="#edit">编辑</a></li><hr></ul></div>');
    const title = find('a[href="#title"]');
    mouse(title, "mouseover");
    expect(isOpen(title)).toBe(true);
    expect(menuOf(title).querySelectorAll(".popup_menu_row a")).toHaveLength(2);
    expect(menuOf(title).querySelector("[popupkey=h]")?.textContent).toBe("历史");
    expect(menuOf(title).querySelector("hr")).not.toBeNull();
    closePopupMenus(root);
    clearViews(root);
    expect(host.children).toHaveLength(0);
});
