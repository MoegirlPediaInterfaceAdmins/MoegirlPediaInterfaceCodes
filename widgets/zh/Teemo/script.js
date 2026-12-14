"use strict";
window.RLQ ||= [];
window.RLQ.push(() => {
    mw.loader.implement("widgetTeemo", () => {
        if (window.navigator.userAgent.toLowerCase().indexOf("mobile") === -1 && $(".skin-vector")[0]) {
            $(() => {
                const content = $("#mw-content-text").addClass("teemo"),
                    temp = {},
                    timeOut = 73;
                let counter = 0, enabled = false, mouseX, mouseY;
                temp.cleanState = (e) => {
                    if (e.pageX - mouseX > 7 || e.pageY - mouseY > 7) {
                        if (enabled) {
                            counter = 0;
                            content.removeClass("stealth");
                        }
                    }
                    temp.mouseX = e.pageX;
                    temp.mouseY = e.pageY;
                };
                $(document).bind("mousemove", temp.cleanState);
                window.setInterval(() => {
                    if (enabled) {
                        if (counter > 2000) {
                            content.addClass("stealth");
                        } else {
                            counter += timeOut;
                        }
                    } else {
                        counter = 0;
                        content.removeClass("stealth");
                    }
                    mouseX = temp.mouseX;
                    mouseY = temp.mouseY;
                }, timeOut);
                $(".TeemoStealth").appendTo("body").addClass("cilent-js").find(".TeemoButton").bind("click", function () {
                    const textNode = $(".TeemoText"),
                        dataset = textNode[0].dataset;
                    if (enabled) {
                        enabled = false;
                        textNode.text(dataset.on);
                        $(this).removeClass("off");
                    } else {
                        enabled = true;
                        $(".TeemoText").text(dataset.off);
                        $(this).addClass("off");
                    }
                }).click();
            });
        }
    });
});
