"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    $(() => {
        $(".navbox.largeNavbox:not(.largeNavboxExeced)").each((_, ele) => {
            const self = $(ele);
            self.addClass("largeNavboxExeced").find(".navbox-title").first().prepend(`<${"span"} class="largeNavbox-toggle"></${"span"}>`);
            const button = self.find(".largeNavbox-toggle");
            button.append(`[<${"a"}>全隐/全显</${"a"}>]`);
            button.find("a").on("click", () => {
                const buttons = self.find(".navbox-list .mw-collapsible-toggle");
                if (buttons.filter(".mw-collapsible-toggle-collapsed").length * 2 > buttons.length) {
                    buttons.filter(".mw-collapsible-toggle-collapsed").click();
                } else {
                    buttons.filter(":not(.mw-collapsible-toggle-collapsed)").click();
                }
            });
        });
        $(".largeNavbox-toggle").css({
            position: "absolute",
            "user-select": "none",
        }).find("a").css("cursor", "pointer");
    });
}]);
