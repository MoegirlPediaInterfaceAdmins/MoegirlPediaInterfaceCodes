"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], async () => {
    await $.ready;
    const customIdPrefix = "mw-customcollapsible-";
    const customTogglePrefix = "mw-customtoggle-";
    const buttons = [];
    $(".photrans-button").each(function () {
        const $this = $(this);
        const $collapsible = $this.find(".mw-collapsible");
        const $target = $this.next();
        if (!$collapsible.length || !$target.length) {
            return;
        }
        buttons.push({ $collapsible, $target });
    });
    if (buttons.length === 0) {
        return;
    }
    await mw.loader.using("jquery.makeCollapsible");
    const claimedTargets = new Set();
    for (const { $collapsible, $target } of buttons) {
        if (claimedTargets.has($target[0])) {
            continue;
        }
        claimedTargets.add($target[0]);
        let targetId = $target.attr("id");
        if (!targetId) {
            let id;
            do {
                id = crypto.randomUUID();
            } while (document.getElementById(`${customIdPrefix}${id}`));
            targetId = `${customIdPrefix}${id}`;
            $target.attr("id", targetId);
            $collapsible.addClass(`${customTogglePrefix}${id}`);
        }
        $collapsible.addClass("mw-customtoggle");

        // 面板已由 MediaWiki 初始化过时，直接复用其折叠 API 绑定触发器。
        if ($target.data("mw-made-collapsible")) {
            const collapsible = $target.data("mw-collapsible");
            if (!collapsible) {
                continue;
            }
            $target.children(".mw-collapsible-toggle-default").hide();
            if (!$collapsible.data("photrans-button-bound")) {
                $collapsible.data("photrans-button-bound", true).on("click keydown", (event) => {
                    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") {
                        return;
                    }
                    if ($(event.target).closest("a[href]").length) {
                        return;
                    }
                    event.preventDefault();
                    if ($target.hasClass("mw-collapsed")) {
                        collapsible.expand();
                    } else {
                        collapsible.collapse();
                    }
                });
            }
            continue;
        }

        const togglers = $collapsible.toArray();
        if (targetId.startsWith(customIdPrefix) && targetId.length > customIdPrefix.length) {
            // 保留已有 ID 对应的其他触发器；ID 重复时只绑定当前按钮，避免切换错面板。
            const duplicateId = [...document.querySelectorAll("[id]")].some((element) => element !== $target[0] && element.id === targetId);
            if (!duplicateId) {
                const toggleClass = `${customTogglePrefix}${targetId.slice(customIdPrefix.length)}`;
                for (const element of document.getElementsByClassName(toggleClass)) {
                    if (!togglers.includes(element)) {
                        togglers.push(element);
                    }
                }
            }
        }
        $target.makeCollapsible({
            $customTogglers: $(togglers).addClass("mw-customtoggle"),
        });
    }
}]);
