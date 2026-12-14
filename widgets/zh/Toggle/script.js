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
    const targetSelector = ".mw-collapsible.toggle-template-button";
    const listToggles = [];
    $(".toggle-template-container").each(function () {
        const $ele = $(this);
        const isParent = $ele.data("customParent") === true; // for Template:Toggle 内联按钮
        const isLeft = $ele.data("customLeft") === true; // for Template:ToggleInline
        const id = $ele.data("customId") || crypto.randomUUID();

        $ele.addClass(`mw-customtoggle-${id}`);

        const $startNode = isParent ? $ele.parent() : $ele;
        let $target = (isLeft ? $startNode.prevAll(targetSelector) : $startNode.nextAll(targetSelector)).first();
        if (!$target.length && isParent && !isLeft && $startNode.is("li")) {
            // MediaWiki 把 GHIACode 的触发器放在列表项里，块级折叠区则在列表外。
            const $list = $startNode.parent("ul, ol");
            if ($list.find(".toggle-template-container").length === 1) {
                $target = $list.nextAll(`.toggle-template-container, ${targetSelector}`).first().filter(targetSelector);
                if ($target.length && !$target.attr("id")) {
                    listToggles.push({ $ele, $target });
                } else {
                    return;
                }
            }
        }
        $target.attr("id", `mw-customcollapsible-${id}`);
    });

    if (!listToggles.length) {
        return;
    }
    await mw.loader.using("jquery.makeCollapsible");
    for (const { $ele, $target } of listToggles) {
        $ele.attr({ role: "button", "aria-controls": $target.attr("id") });
        if (!$target.data("mw-made-collapsible")) {
            $target.makeCollapsible();
            continue;
        }
        if ($ele.hasClass("mw-customtoggle")) {
            continue; // 目标在模块加载期间已由 MediaWiki 绑定。
        }
        const collapsible = $target.data("mw-collapsible");
        if (!collapsible) {
            continue;
        }

        // 已初始化的折叠区不会重新绑定自定义按钮，复用原有展开/折叠接口。
        const sync = () => {
            const expanded = !$target.hasClass("mw-collapsed");
            $target.toggle(expanded);
            $ele.attr("aria-expanded", String(expanded));
        };
        $target.children(".mw-collapsible-toggle-default").hide();
        $target.on("afterExpand.mw-collapsible afterCollapse.mw-collapsible", sync);
        $ele.attr("tabindex", "0").on("click keydown", (event) => {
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
        sync();
    }
}]);
