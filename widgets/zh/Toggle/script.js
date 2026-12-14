"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], async () => {
    $(window).on("load", () => {
        $(".mw-customtoggle > span > a > img").on("click", function () {
            $(this).closest("span").click();
            return false;
        });
    });
    await $.ready;
    const triggerSelector = ".toggle-template-container";
    const targetSelector = ".mw-collapsible.toggle-template-button";
    const claimedTargets = new Set();
    const listToggles = [];
    $(triggerSelector).each(function () {
        const $ele = $(this);
        const isParent = $ele.data("customParent") === true; // for Template:Toggle 内联按钮
        const isLeft = $ele.data("customLeft") === true; // for Template:ToggleInline
        const id = $ele.data("customId") || crypto.randomUUID();

        $ele.addClass(`mw-customtoggle-${id}`);

        const $startNode = isParent ? $ele.parent() : $ele;
        let $target = (isLeft ? $startNode.prevAll(targetSelector) : $startNode.nextAll(targetSelector)).first();
        if ($target.length) {
            if (!claimedTargets.has($target[0])) {
                $target.attr("id", `mw-customcollapsible-${id}`);
                claimedTargets.add($target[0]);
            }
            return;
        }
        if (!isParent || isLeft || !$startNode.is("li")) {
            return;
        }

        // GHIACode 的触发器在列表项里，配套的块级折叠区在列表外。
        const $list = $startNode.parent("ul, ol");
        if ($list.find(triggerSelector).length !== 1) {
            return;
        }
        $target = $list.nextAll().filter((_, element) => {
            const $element = $(element);
            return $element.is(targetSelector) || $element.is(triggerSelector) || $element.find(triggerSelector).length > 0;
        }).first().filter(targetSelector);
        if (!$target.length || claimedTargets.has($target[0])) {
            return;
        }
        claimedTargets.add($target[0]);
        if (!$target.attr("id")) {
            $target.attr("id", `mw-customcollapsible-${id}`);
        }
        listToggles.push({ $ele, $target, id });
    });

    if (!listToggles.length) {
        return;
    }
    await mw.loader.using("jquery.makeCollapsible");
    for (const { $ele, $target, id } of listToggles) {
        $ele.attr({ role: "button", tabindex: "0", "aria-controls": $target.attr("id") });
        const sync = () => {
            const expanded = !$target.hasClass("mw-collapsed");
            $target.toggle(expanded);
            $ele.attr("aria-expanded", expanded ? "true" : "false");
        };
        // 外层必须先可见，原生折叠模块才能显示其内容。只处理本面板，不响应嵌套面板冒泡。
        $target.on("beforeExpand.mw-collapsible", (event) => {
            if (event.target === $target[0]) {
                $target.show();
            }
        }).on("afterExpand.mw-collapsible afterCollapse.mw-collapsible", (event) => {
            if (event.target === $target[0]) {
                sync();
            }
        });

        if (!$target.data("mw-made-collapsible")) {
            if ($target.attr("id") === `mw-customcollapsible-${id}`) {
                $target.makeCollapsible();
            } else {
                // 已有 ID 可能被锚点或其他代码引用，不改名。
                $target.makeCollapsible({ $customTogglers: $ele.addClass("mw-customtoggle") });
            }
        } else if (!$ele.hasClass("mw-customtoggle")) {
            const collapsible = $target.data("mw-collapsible");
            if (!collapsible) {
                continue;
            }
            // MediaWiki 已经初始化了面板而没有绑定本触发器，复用其 API。
            $target.children(".mw-collapsible-toggle-default").hide();
            $ele.addClass("mw-customtoggle").on("click keydown", (event) => {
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
        sync();
    }
}]);
