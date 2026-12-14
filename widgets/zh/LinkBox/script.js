"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    mw.loader.implement("widgetLinkBox", () => {
        if (window.navigator.userAgent.toLowerCase().indexOf("mobile") !== -1 || !$("body.skin-vector")[0]) {
            return $(".linkBox").each(function () {
                const self = $(this);
                self.css({
                    "float": "none",
                    width: `${self.children().first().width()}px`,
                    margin: "0 auto",
                });
            });
        }
        if ($(".linkBox")[0] && $("#commonTalkBox")[0]) {
            $("#commonTalkBox").before('<div id="linkBoxSpace" />');
            $(".linkBox").each(function () {
                if ($(this).hasClass("left")) {
                    $("<div/>", {
                        attr: {
                            "class": "linkBoxSpace left",
                        },
                    }).append($(this)).appendTo("#linkBoxSpace");
                } else {
                    $("<div/>", {
                        attr: {
                            "class": "linkBoxSpace right",
                        },
                    }).append($(this)).appendTo("#linkBoxSpace");
                }
            });
        }
    });
}]);
