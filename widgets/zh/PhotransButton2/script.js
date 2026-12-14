"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.base"], async () => {
    await $.ready;
    $(".photrans-button").each(function () {
        const $this = $(this);
        const id = crypto.randomUUID();
        $this.find(".mw-collapsible").addClass(`mw-customtoggle-${id}`).attr("id", `mw-customcollapsible-${id}`);
        $this.next().attr("id", `mw-customcollapsible-${id}`);
    });
}]);
