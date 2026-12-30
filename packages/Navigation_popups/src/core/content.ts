import type { VNode } from "vue";
import NavigationMenu from "./NavigationMenu.vue";
import WikiPreview from "./WikiPreview.vue";
import { Vue } from "./runtime.ts";

export interface PopupSlot {
    id: string;
    className: string;
    children: PopupSlot[];
}

export type PopupContent = VNode | string | Node | null | undefined;

// 链接 DSL 仍负责权限、快捷键、组合菜单行和用户自定义分隔符。
// 将入口和行交给 Vue 排版，保留行内原生链接的修饰键、右键和子预览行为。
const renderNavigation = (html: string): VNode => {
    const template = document.createElement("template");
    template.innerHTML = html;
    const parts = Array.from(template.content.childNodes, (node) => {
        if (node instanceof HTMLElement && node.classList.contains("popup_drop")) {
            const trigger = node.firstElementChild as HTMLElement;
            const menu = node.getElementsByClassName("popup_menu")[0];
            const rows = Array.from(menu.children, (row) => ({
                divider: row.matches("hr"),
                kind: row.className,
                html: row.innerHTML,
            }));
            return { label: trigger.matches("button") ? trigger.textContent : "", html: trigger.innerHTML, rows };
        }
        return { html: node instanceof Element ? node.outerHTML : String(node.textContent).replace(/&/g, "&amp;").replace(/</g, "&lt;") };
    });
    return Vue.h(NavigationMenu, { parts });
};

export const clearViews = (root: HTMLElement): void => {
    for (const host of root.querySelectorAll<HTMLElement>("[data-popup-view]")) {
        Vue.render(null, host);
    }
};

export const writeContent = (host: HTMLElement, name: string, value: PopupContent, append?: boolean): void => {
    if (append) {
        if (typeof value === "string") {
            host.insertAdjacentHTML("beforeend", value);
        } else if (value instanceof Node) {
            host.append(value);
        } else if (value) {
            const extra = document.createElement("span");
            host.append(extra);
            writeContent(extra, name, value);
        }
        return;
    }
    clearViews(host);
    if (host.hasAttribute("data-popup-view")) {
        Vue.render(null, host);
        host.removeAttribute("data-popup-view");
    }
    host.replaceChildren();
    if (value instanceof Node) {
        host.append(value);
        return;
    }
    if (!value) {
        return;
    }
    let view: VNode;
    if (typeof value === "string") {
        if (!host.closest(".navpopup")) {
            host.innerHTML = value;
            return;
        }
        if (name === "popupTopLinks" || name === "popupRedirTopLinks") {
            view = renderNavigation(value);
        } else {
            view = Vue.h(WikiPreview, { html: value });
        }
    } else {
        view = value;
    }
    host.setAttribute("data-popup-view", "");
    Vue.render(view, host);
};
