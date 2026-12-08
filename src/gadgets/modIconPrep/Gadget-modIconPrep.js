"use strict";

(() => {
    if (!["Recentchanges", "Watchlist", "Recentchangeslinked", "Contributions"].includes(mw.config.get("wgCanonicalSpecialPageName"))) {
        return;
    }

    const containerSelector = ".mw-rcfilters-ui-highlights-enhanced-toplevel";
    const statusIconSelector = "i.mod-status-icon";
    const linksSpanSelector = "span.mw-changeslist-links";
    const trailingIconSelector = `.mw-changeslist-line-inner ${linksSpanSelector} ${statusIconSelector}`;
    const countWrapperSelector = ".pc-mip-count-wrapper";

    const addGroupCount = (row) => {
        const inner = row.querySelector("td.mw-changeslist-line-inner");
        if (!inner || row.querySelector(countWrapperSelector)) {
            return;
        }

        // 每个折叠组只扫描一次，同时取数量和第一个审核图标。
        let count = 0;
        let firstIcon;
        for (let sibling = row.nextElementSibling; sibling && !sibling.matches(containerSelector); sibling = sibling.nextElementSibling) {
            const icons = sibling.querySelectorAll(statusIconSelector);
            count += icons.length;
            firstIcon ??= icons[0];
        }
        if (!firstIcon) {
            return;
        }

        const icon = firstIcon.cloneNode(true);
        const badge = document.createElement("span");
        badge.className = "pc-mip-count";
        badge.textContent = String(count);
        icon.append(badge);

        const wrapper = document.createElement("span");
        wrapper.className = "pc-mip-count-wrapper";
        wrapper.style.cssText = "position: relative; display: inline-block; contain: none;";
        wrapper.append(icon);
        inner.prepend(wrapper);
    };

    const removeTrailingIcons = (row) => {
        if (row.matches(".mw-changeslist-src-mw-edit, .mw-changeslist-src-mw-new")) {
            for (const icon of row.querySelectorAll(trailingIconSelector)) {
                const prevNode = icon.previousSibling;
                if (prevNode?.nodeType === Node.TEXT_NODE) {
                    prevNode.remove();
                }
                icon.remove();
            }
        }
        if (row.matches(".mw-changeslist-src-mw-log")) {
            for (const icon of row.querySelectorAll(trailingIconSelector)) {
                icon.closest(linksSpanSelector)?.remove();
            }
        }
    };

    const processChangesList = () => {
        const rows = document.querySelectorAll(containerSelector);
        for (const row of rows) {
            addGroupCount(row);
        }
        // 先完成计数，再清理原图标，以免改变各组计入的图标数量。
        for (const row of rows) {
            removeTrailingIcons(row);
        }
    };

    let timeout;
    const scheduleProcess = () => {
        clearTimeout(timeout);
        timeout = setTimeout(processChangesList, 300);
    };

    $(document).ready(() => {
        clearTimeout(timeout);
        processChangesList();
    });
    mw.hook("wikipage.content").add(scheduleProcess);
    $(window).on("rcfilters-dynamic-updates-complete", scheduleProcess);
    $(document).on("mw.cx.event.vc.rcupdates", scheduleProcess);
})();
