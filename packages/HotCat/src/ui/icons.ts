import { HC } from "../config/hotcat.ts";
import { make } from "../util/dom.ts";
import type { HotCatLinks } from "../config/messages.ts";

// Codex 图标（GPL-2.0-or-later）：
// https://github.com/wikimedia/design-codex/tree/main/packages/codex-icons/src/images
const paths = {
    check: "M18.154 3.837 8 16.8H6.65l-4.8-3.6 1.2-1.6 4.02 3.015 9.517-12.02z",
    close: "M16.707 4.707 11.414 10l5.293 5.293-1.414 1.414L10 11.414l-5.293 5.293-1.414-1.414L8.586 10 3.293 4.707l1.414-1.414L10 8.586l5.293-5.293z",
    add: "M11 9h7v2h-7v7H9v-7H2V9h7V2h2z",
    subtract: "M18 11H2V9h16z",
    edit: "m15.4.4 4.2 4.2-3.2 3.2-4.2-4.2zM10.8 5 15 9.2l-8.6 8.6-4.5 1.5-1.2-1.2 1.5-4.5z",
    arrowUp: "M16.414 7.71 15 9.124l-4-4V19H9V5.124l-4 4L3.586 7.71l5.707-5.707h1.414z",
    arrowDown: "M11 1v13.876l4-4 1.414 1.414-5.707 5.707H9.293L3.586 12.29 5 10.876l4 4V1z",
    undo: "m9.124 4-3 3H11a6 6 0 0 1 6 6v5h-2v-5a4 4 0 0 0-4-4H6.124l3 3-1.414 1.414-4.707-4.707V7.293L7.71 2.586z",
};

const createIcon = (name: keyof typeof paths): SVGSVGElement => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "hotcat-icon");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", paths[name]);
    svg.appendChild(path);
    return svg;
};

const actions: Record<keyof HotCatLinks, [string, keyof typeof paths]> = {
    add: ["(+)", "add"],
    remove: ["(−)", "subtract"],
    change: ["(±)", "edit"],
    up: ["(↑)", "arrowUp"],
    down: ["(↓)", "arrowDown"],
    restore: ["(×)", "undo"],
    undo: ["(×)", "undo"],
};

const styleQuietLink = (link: HTMLAnchorElement, label: string, iconOnly: boolean): void => {
    link.className = "cdx-button cdx-button--fake-button--enabled cdx-button--weight-quiet hotcat-action";
    if (iconOnly) {
        link.classList.add("cdx-button--icon-only");
    }
    link.title = label;
    link.setAttribute("aria-label", label);
};

/** 保留 HotCat.links 的自定义文案，只将默认符号替换为图标。 */
const styleAction = (link: HTMLAnchorElement, action: keyof HotCatLinks): void => {
    const [label, icon] = actions[action];
    const useIcon = HC.links[action] === label;
    styleQuietLink(link, HC.tooltips[action], useIcon);
    link.appendChild(useIcon ? createIcon(icon) : make(HC.links[action], true));
};

const styleBatchAction = (link: HTMLAnchorElement): void => {
    const useIcon = HC.addmulti === "<span>+<sup>+</sup></span>";
    styleQuietLink(link, HC.multi_tooltip, useIcon);
    if (useIcon) {
        link.appendChild(createIcon("add"));
        const mark = make("sup");
        mark.textContent = "+";
        mark.setAttribute("aria-hidden", "true");
        link.appendChild(mark);
    } else {
        link.innerHTML = HC.addmulti;
    }
};

/** 缺省用 Codex 图标；仍允许用户设置自定义图像地址。 */
const updateStatus = (status: HTMLElement, exists: boolean): void => {
    const label = exists ? HC.messages.category_exists : HC.messages.category_missing;
    status.title = label;
    status.setAttribute("aria-label", label);
    status.classList.toggle("hotcat-status--exists", exists);
    status.classList.toggle("hotcat-status--missing", !exists);
    const url = exists ? HC.existsYes : HC.existsNo;
    if (url) {
        const img = make("img");
        img.src = url;
        img.alt = "";
        status.replaceChildren(img);
    } else {
        status.replaceChildren(createIcon(exists ? "check" : "close"));
    }
};

export { styleAction, styleBatchAction, updateStatus };
