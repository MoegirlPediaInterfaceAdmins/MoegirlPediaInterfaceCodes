// 菜单仍使用原有的导航链接和 ul.popup_menu；仅增强交互及视口定位。
interface PopupMenu {
    drop: HTMLElement;
    trigger: HTMLElement;
    menu: HTMLElement;
}

const menus = new WeakMap<HTMLElement, { close(): void; position(): void }>();

export const closePopupMenus = (root: HTMLElement): void => {
    menus.get(root)?.close();
};

export const positionPopupMenu = (root: HTMLElement): void => {
    menus.get(root)?.position();
};

export const bindPopupMenus = (root: HTMLElement): () => void => {
    let active: PopupMenu | null = null;
    let locked = false;
    let restoringFocus = false;

    const getMenu = (target: EventTarget | null): PopupMenu | null => {
        const drop = target instanceof Element ? target.closest<HTMLElement>(".popup_drop") : null;
        if (!drop || !root.contains(drop)) {
            return null;
        }
        // popupActionsMenu=false 时原有主链接同时是菜单的悬停入口。
        const trigger = drop.querySelector<HTMLElement>(":scope > .popup_menu_trigger, :scope > .popup_mainlink > a");
        const menu = drop.querySelector<HTMLElement>(":scope > ul.popup_menu");
        return trigger && menu ? { drop, trigger, menu } : null;
    };

    const position = (): void => {
        if (!active) {
            return;
        }
        const { trigger, menu } = active;
        if (!root.contains(trigger) || !root.contains(menu)) {
            close();
            return;
        }
        const rect = trigger.getBoundingClientRect();
        const { clientWidth, clientHeight } = document.documentElement;
        // 滚动抬头或预览内容时，触发器若已完全滚出裁剪区域，就不再保留悬空菜单。
        const clip = trigger.closest(".popup-heading, .popup-scroll-body")?.getBoundingClientRect();
        if (
            rect.bottom < Math.max(0, clip?.top ?? 0)
            || rect.top > Math.min(clientHeight, clip?.bottom ?? clientHeight)
            || rect.right < Math.max(0, clip?.left ?? 0)
            || rect.left > Math.min(clientWidth, clip?.right ?? clientWidth)
        ) {
            close();
            return;
        }
        const margin = 8;
        const below = Math.max(0, clientHeight - rect.bottom - margin);
        const above = Math.max(0, rect.top - margin);
        const height = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
        const openAbove = height > below && above > below;
        menu.style.maxHeight = `${openAbove ? above : below}px`;
        const left = getComputedStyle(trigger).direction === "rtl" ? rect.right - menu.offsetWidth : rect.left;
        menu.style.left = `${Math.max(margin, Math.min(left, clientWidth - menu.offsetWidth - margin))}px`;
        menu.style.top = `${openAbove ? rect.top - menu.offsetHeight : rect.bottom}px`;
    };

    // 仅在菜单打开时监听全局事件，避免为每个缓存中的弹窗保留全局监听。
    const outside = (event: Event): void => {
        if (active && (!(event.target instanceof Node) || !active.drop.contains(event.target))) {
            close();
        }
    };

    // 悬停打开但焦点仍在正文时，Esc 也能收起菜单，不抢夺正文焦点。
    const outsideKeydown = (event: KeyboardEvent): void => {
        if (event.key === "Escape") {
            close();
        }
    };

    const observer = new MutationObserver(position);
    const close = (): void => {
        if (!active) {
            return;
        }
        active.trigger.setAttribute("aria-expanded", "false");
        Reflect.deleteProperty(active.menu.dataset, "popupOpen");
        active = null;
        locked = false;
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("focusin", outside, true);
        document.removeEventListener("keydown", outsideKeydown);
        window.removeEventListener("scroll", position, true);
        window.removeEventListener("resize", position);
        observer.disconnect();
    };

    const open = (parts: PopupMenu, lock: boolean): void => {
        if (active?.menu !== parts.menu) {
            close();
            active = parts;
            active.trigger.setAttribute("aria-expanded", "true");
            active.menu.dataset.popupOpen = "";
            document.addEventListener("pointerdown", outside, true);
            document.addEventListener("focusin", outside, true);
            document.addEventListener("keydown", outsideKeydown);
            window.addEventListener("scroll", position, true);
            window.addEventListener("resize", position);
            observer.observe(root, { childList: true, subtree: true });
            position();
        }
        locked = lock;
    };

    const mouseover = (event: MouseEvent): void => {
        const parts = getMenu(event.target);
        if (parts && (!active || !locked && !active.drop.contains(document.activeElement))) {
            open(parts, false);
        }
    };

    const mouseout = (event: MouseEvent): void => {
        if (
            active && active.menu === getMenu(event.target)?.menu && !locked
            && !active.drop.contains(document.activeElement)
            && (!(event.relatedTarget instanceof Node) || !active.drop.contains(event.relatedTarget))
        ) {
            close();
        }
    };

    const focusin = (event: FocusEvent): void => {
        const parts = getMenu(event.target);
        if (!restoringFocus && parts?.trigger === event.target && parts.trigger.matches(":focus-visible")) {
            open(parts, false);
        }
    };

    const click = (event: MouseEvent): void => {
        const parts = getMenu(event.target);
        if (parts?.trigger instanceof HTMLButtonElement && event.target instanceof Node && parts.trigger.contains(event.target)) {
            if (active?.menu === parts.menu && locked) {
                close();
            } else {
                open(parts, true);
            }
        } else if (active && event.target instanceof Element && active.menu.contains(event.target.closest("a"))) {
            close();
        }
    };

    const keydown = (event: KeyboardEvent): void => {
        if (event.key === "Escape" && active) {
            const { trigger } = active;
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
            restoringFocus = true;
            trigger.focus();
            restoringFocus = false;
            return;
        }
        const parts = getMenu(event.target);
        if (!parts || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            return;
        }
        event.preventDefault();
        open(parts, true);
        const items = [...parts.menu.querySelectorAll<HTMLElement>("a[href]")];
        if (items.length === 0) {
            return;
        }
        const index = items.findIndex((item) => item === document.activeElement);
        const next = event.key === "Home" || event.key === "ArrowDown" && index < 0
            ? 0
            : event.key === "End" || event.key === "ArrowUp" && index < 0
                ? items.length - 1
                : (index + items.length + (event.key === "ArrowDown" ? 1 : -1)) % items.length;
        items[next]?.focus();
    };

    root.addEventListener("mouseover", mouseover);
    root.addEventListener("mouseout", mouseout);
    root.addEventListener("focusin", focusin);
    root.addEventListener("click", click);
    root.addEventListener("keydown", keydown);
    menus.set(root, { close, position });

    return () => {
        close();
        root.removeEventListener("mouseover", mouseover);
        root.removeEventListener("mouseout", mouseout);
        root.removeEventListener("focusin", focusin);
        root.removeEventListener("click", click);
        root.removeEventListener("keydown", keydown);
        menus.delete(root);
    };
};
