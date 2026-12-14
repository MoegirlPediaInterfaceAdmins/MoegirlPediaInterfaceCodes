"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    $(".hover").each(function () {
        let height = 0,
            width = 0;
        $(this).children().each(function () {
            $(this).height() > height && (height = $(this).height());
            $(this).width() > width && (width = $(this).width());
        });
        /width\s*:\s*\d+[a-z]+/.test($(this).attr("style")) || $(this).width(width);
        /height\s*:\s*\d+[a-z]+/.test($(this).attr("style")) || $(this).height(height);
    });
}]);
