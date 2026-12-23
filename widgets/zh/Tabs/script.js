"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], () => {
    const TAB_INDEX_ATTR = "data-tabs-index";
    const TAB_INIT_ATTR = "data-tabs-initialized";

    const getDirectChildByClass = (parent, className) => {
        for (const child of parent.children) {
            if (child.classList.contains(className)) {
                return child;
            }
        }
        return null;
    };

    const getDirectChildrenByClass = (parent, className) => {
        const result = [];
        for (const child of parent.children) {
            if (child.classList.contains(className)) {
                result.push(child);
            }
        }
        return result;
    };

    const getTabIndex = (ele) => ele.getAttribute(TAB_INDEX_ATTR);

    let scrollScheduled = false;
    const notifyTabScroll = () => {
        if (scrollScheduled) {
            return;
        }
        scrollScheduled = true;
        requestAnimationFrame(() => {
            scrollScheduled = false;
            window.dispatchEvent(new Event("scroll"));
        });
    };

    let tabGroupUid = 0;
    const wireTabAccessibility = (labels, contents) => {
        const contentByIndex = new Map();
        for (const content of contents) {
            const idx = getTabIndex(content);
            if (idx !== null) {
                contentByIndex.set(idx, content);
            }
        }
        const groupId = ++tabGroupUid;
        for (const label of labels) {
            const idx = getTabIndex(label);
            const content = idx !== null ? contentByIndex.get(idx) : null;
            if (content) {
                if (!label.id) {
                    label.id = `moe-tabs-${groupId}-tab-${idx}`;
                }
                if (!content.id) {
                    content.id = `moe-tabs-${groupId}-panel-${idx}`;
                }
                if (!label.hasAttribute("aria-controls")) {
                    label.setAttribute("aria-controls", content.id);
                }
                if (!content.hasAttribute("aria-labelledby")) {
                    content.setAttribute("aria-labelledby", label.id);
                }
            }
        }
    };

    let hashScrollTimer = null;
    let pendingHashScrollTarget = null;
    const handledHashTargets = new WeakSet();
    const clearPendingHashScroll = () => {
        if (hashScrollTimer !== null) {
            clearTimeout(hashScrollTimer);
            hashScrollTimer = null;
        }
        pendingHashScrollTarget = null;
    };

    const activateTab = (tabsEl, tabIndex, { notifyScroll = true, keepHashScroll = false } = {}) => {
        if (!keepHashScroll) {
            clearPendingHashScroll();
        }
        const tabLabel = getDirectChildByClass(tabsEl, "moe-tabs-labels");
        const tabContent = getDirectChildByClass(tabsEl, "moe-tabs-contents");
        if (!tabLabel || !tabContent) {
            return;
        }
        const normalizedIndex = `${tabIndex}`;
        const labels = getDirectChildrenByClass(tabLabel, "moe-tabs-label");
        const contents = getDirectChildrenByClass(tabContent, "moe-tabs-content");
        const targetLabel = labels.find((ele) => getTabIndex(ele) === normalizedIndex);
        const targetContent = contents.find((ele) => getTabIndex(ele) === normalizedIndex);
        if (!targetLabel || !targetContent) {
            return;
        }
        for (const label of labels) {
            const isSelected = label === targetLabel;
            label.classList.toggle("is-selected", isSelected);
            label.setAttribute("aria-selected", isSelected ? "true" : "false");
            label.setAttribute("tabindex", isSelected ? "0" : "-1");
        }
        for (const content of contents) {
            content.classList.toggle("is-selected", content === targetContent);
        }
        if (notifyScroll) {
            notifyTabScroll();
        }
    };

    const initTabsContainer = (tabsEl) => {
        if (tabsEl.hasAttribute(TAB_INIT_ATTR)) {
            return;
        }
        const tabLabel = getDirectChildByClass(tabsEl, "moe-tabs-labels");
        const tabContent = getDirectChildByClass(tabsEl, "moe-tabs-contents");
        if (!tabLabel || !tabContent) {
            return;
        }
        const labels = getDirectChildrenByClass(tabLabel, "moe-tabs-label");
        const contents = getDirectChildrenByClass(tabContent, "moe-tabs-content");
        wireTabAccessibility(labels, contents);
        tabsEl.setAttribute(TAB_INIT_ATTR, "1");
    };

    const decodeHash = (rawHash) => {
        try {
            return decodeURIComponent(rawHash);
        } catch {
            return rawHash;
        }
    };

    const activateHashTab = ({ scopeRoot = null, force = false } = {}) => {
        const hash = decodeHash(location.hash.replace(/^#/, ""));
        if (!hash) {
            clearPendingHashScroll();
            return;
        }
        const target = document.getElementById(hash);
        if (!target) {
            if (!scopeRoot) {
                clearPendingHashScroll();
            }
            return;
        }
        if (scopeRoot && (!scopeRoot.contains(target) || !force && handledHashTargets.has(target))) {
            return;
        }
        if (pendingHashScrollTarget === target && hashScrollTimer !== null) {
            return;
        }
        clearPendingHashScroll();
        handledHashTargets.add(target);
        let tabLookup = target;
        const unselectedPanels = [];
        while (tabLookup) {
            const panel = tabLookup.closest(".moe-tabs-content:not(.is-selected)");
            if (!panel) {
                break;
            }
            unselectedPanels.push(panel);
            tabLookup = panel.parentElement;
        }
        if (unselectedPanels.length === 0) {
            return;
        }
        for (let i = unselectedPanels.length - 1; i >= 0; i--) {
            const panel = unselectedPanels[i];
            const tabsEl = panel.parentElement?.parentElement;
            if (tabsEl?.classList.contains("moe-tabs")) {
                activateTab(tabsEl, getTabIndex(panel), { keepHashScroll: true });
            }
        }
        pendingHashScrollTarget = target;
        hashScrollTimer = setTimeout(() => {
            hashScrollTimer = null;
            pendingHashScrollTarget = null;
            if (!target.isConnected) {
                return;
            }
            const offset = $(target).offset();
            if (offset) {
                $("html, body").scrollTop(offset.top - window.innerHeight / 8);
            }
        }, 50);
    };

    const initTabsInContent = (content) => {
        const root = content instanceof Element || content instanceof Document ? content : content?.[0];
        if (!root) {
            return;
        }
        if (root instanceof Element && root.matches(".moe-tabs")) {
            initTabsContainer(root);
        }
        root.querySelectorAll(".moe-tabs").forEach(initTabsContainer);
        activateHashTab({ scopeRoot: root });
    };

    const resolveTabLabel = (target) => {
        if (!(target instanceof Element)) {
            return null;
        }
        const label = target.closest(".moe-tabs-label");
        const tabLabel = label?.parentElement;
        const tabsEl = tabLabel?.parentElement;
        if (!label || !tabLabel?.classList.contains("moe-tabs-labels") || !tabsEl?.classList.contains("moe-tabs")) {
            return null;
        }
        return { label, tabLabel, tabsEl };
    };

    let tabEventsBound = false;
    const bindTabDelegation = () => {
        if (tabEventsBound) {
            return;
        }
        tabEventsBound = true;
        // 使用 jQuery 委托以兼容外部脚本对 .moe-tabs-label 调用 .trigger("click")
        $(document).on("click", ".moe-tabs > .moe-tabs-labels > .moe-tabs-label", (event) => {
            const resolved = resolveTabLabel(event.currentTarget);
            if (!resolved) {
                return;
            }
            event.stopPropagation();
            activateTab(resolved.tabsEl, getTabIndex(resolved.label));
        });
        document.addEventListener("keydown", (event) => {
            const resolved = resolveTabLabel(event.target);
            if (!resolved || event.target !== resolved.label) {
                return;
            }
            const { label, tabLabel, tabsEl } = resolved;
            const labels = getDirectChildrenByClass(tabLabel, "moe-tabs-label");
            const currentIndex = labels.indexOf(label);
            if (currentIndex === -1) {
                return;
            }
            const isVertical = tabsEl.classList.contains("moe-tabs--left") || tabsEl.classList.contains("moe-tabs--right");
            const prevKey = isVertical ? "ArrowUp" : "ArrowLeft";
            const nextKey = isVertical ? "ArrowDown" : "ArrowRight";

            let targetLabel = null;
            if (event.key === "Enter" || event.key === " ") {
                targetLabel = label;
            } else if (event.key === prevKey) {
                targetLabel = labels[(currentIndex - 1 + labels.length) % labels.length];
            } else if (event.key === nextKey) {
                targetLabel = labels[(currentIndex + 1) % labels.length];
            } else if (event.key === "Home") {
                targetLabel = labels[0];
            } else if (event.key === "End") {
                targetLabel = labels[labels.length - 1];
            }
            if (targetLabel) {
                event.preventDefault();
                targetLabel.focus();
                activateTab(tabsEl, getTabIndex(targetLabel));
            }
        });
    };

    $(() => {
        bindTabDelegation();
        document.querySelectorAll(".mw-parser-output").forEach(initTabsInContent);
        mw.hook("wikipage.content").add(initTabsInContent);
        $(window).on("hashchange.tabsWidget", () => activateHashTab({ force: true }));
        activateHashTab();
    });
}]);
