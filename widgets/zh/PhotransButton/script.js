"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const button = $("#photrans-button");
    if (button.length === 1) {
        button.html('[<a href="javascript: void(0);"><' + "/a>]");
        const a = button.find("a");
        const body = $("body");
        const {
            toVisible,
            toHidden,
        } = button[0].dataset;
        a.text(toHidden);
        button.on("click", () => {
            body.toggleClass("photrans-ruby-hidden");
            a.text(body.hasClass("photrans-ruby-hidden") ? toVisible : toHidden);
            return false;
        });
    }
}]);
