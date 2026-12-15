"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], async () => {
    await $.ready;
    const customIdPrefix = "mw-customcollapsible-";
    const fallbackTogglers = [];
    $(".photrans-button").each(function () {
        const $this = $(this);
        const $collapsible = $this.find(".mw-collapsible");
        const $target = $this.next();
        if (!$collapsible.length || !$target.length) {
            return;
        }
        const targetId = $target.attr("id");
        if (targetId) {
            if (targetId.startsWith(customIdPrefix) && targetId.length > customIdPrefix.length) {
                $collapsible.addClass(`mw-customtoggle-${targetId.slice(customIdPrefix.length)}`);
                return;
            }
            // 保留相邻元素已有的 id，改用 makeCollapsible 绑定触发器。
            fallbackTogglers.push({ $collapsible, $target });
            return;
        }
        let id;
        do {
            id = crypto.randomUUID();
        } while (document.getElementById(`${customIdPrefix}${id}`));
        $collapsible.addClass(`mw-customtoggle-${id}`);
        $target.attr("id", `${customIdPrefix}${id}`);
    });
    if (fallbackTogglers.length > 0) {
        await mw.loader.using("jquery.makeCollapsible");
        for (const { $collapsible, $target } of fallbackTogglers) {
            if (!$target.data("mw-made-collapsible")) {
                $target.makeCollapsible({ $customTogglers: $collapsible.addClass("mw-customtoggle") });
            }
        }
    }
}]);
