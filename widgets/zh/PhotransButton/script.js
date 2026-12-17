"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const button = $("#photrans-button");
    if (button.length === 1 && !button.data("photransInitialized")) {
        const control = button.children(".photrans-button-control");
        if (!control.length) {
            // 兼容仍在使用旧空占位符的页面。
            const fallback = document.createElement("a");
            fallback.href = "#";
            button.append("[", fallback, "]");
        }
        const a = button.find("a").first();
        const body = $("body");
        const {
            toVisible,
            toHidden,
        } = button[0].dataset;
        a.text(toHidden);
        button.data("photransInitialized", true).on("click", () => {
            body.toggleClass("photrans-ruby-hidden");
            a.text(body.hasClass("photrans-ruby-hidden") ? toVisible : toHidden);
            return false;
        });
        control.show();
    }
}]);
