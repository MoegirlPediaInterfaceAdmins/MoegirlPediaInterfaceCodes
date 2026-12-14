"use strict";
window.RLQ ||= [];
window.RLQ.push(() => {
    $(window).on("load", () => {
        (function exec() {
            const e = $(".closerButton .mw-collapsible-toggle");
            if (!e[0]) {
                return setTimeout(exec, 1000);
            }
            e.css("float", "none").each(function () {
                $(this).appendTo($(this).parent());
            });
        })();
    });
});
