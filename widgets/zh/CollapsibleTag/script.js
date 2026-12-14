"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], async () => {
    await $.ready;
    $(".collapsible-tag").each(function () {
        const $this = $(this);
        const id = $this.data("customName") || crypto.randomUUID();
        $this.children(".mw-collapsible").addClass(`mw-customtoggle-${id}`).attr("id", `mw-customcollapsible-${id}`);
    });
}]);
