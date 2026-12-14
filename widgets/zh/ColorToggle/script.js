"use strict";
window.RLQ ||= [];
window.RLQ.push(() => {
    mw.loader.implement("widgetColorToggle", ($) => {
        $(() => {
            const remember = (flag) => {
                if (typeof flag === "boolean") {
                    const exp = new Date();
                    exp.setTime(exp.getTime() + 12450 * 24 * 60 * 60 * 1000);
                    if (window.localStorage) {
                        localStorage.setItem("widgetColorToggleFlag", !!flag);
                    } else { document.cookie = `widgetColorToggleFlag=${!!flag};expires=${exp.toGMTString()}`; }
                } else {
                    if (window.localStorage) {
                        return localStorage.getItem("widgetColorToggleFlag") === "true";
                    }

                    const arr = document.cookie.match(/(^| )widgetColorToggleFlag=([^;]*)(;|$)/);
                    if (arr) {
                        return arr[2] === "true";
                    }
                    return false;
                }
            };
            let button = $(".colorToggleButton:first");
            const block = $(".colorToggleBlock");
            if (!button[0]) {
                block.first().before('<span class="colorToggleButton"></span>');
                button = $(".colorToggleButton:first");
            }
            button.append($("<input/>", {
                attr: {
                    type: "button",
                },
                val: "一键去除歌词颜色",
                bind: {
                    click: function () {
                        if (block.first().attr("style")) {
                            block.removeAttr("style");
                            $(this).val("一键还原歌词颜色");
                            remember(true);
                        } else {
                            block.each((_, ele) => {
                                $(ele).css("color", ele.dataset.color);
                            });
                            $(this).val("一键去除歌词颜色");
                            remember(false);
                        }
                    },
                },
            }));
            if (remember()) {
                button.find("input").click();
            }
        });
    });
});
