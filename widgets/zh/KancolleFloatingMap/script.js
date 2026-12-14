// <pre>
"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const floatElm = $(decodeURIComponent("%3Cdiv%20class%3D%22floatTopRight%22%3E%3Cdiv%20class%3D%22thumb%20tnone%22%3E%3Cdiv%20class%3D%22thumbinner%22%3E%3Cdiv%20class%3D%22KCMap%22%3E%3C%2Fdiv%3E%3Cdiv%20class%3D%22thumbcaption%22%3E%3Cdiv%20id%3D%22closeKCMap%22%20style%3D%22float%3Aright%3Bcursor%3Apointer%3Bfont-size%3A%20x-large%3B%22%20title%3D%22%E5%85%B3%E9%97%AD%E6%B5%AE%E5%8A%A8%E5%9C%B0%E5%9B%BE%22%3E%C3%97%3C%2Fdiv%3E%3Cdiv%20style%3D%22text-align%3Acenter%22%3E%E5%BD%93%E5%89%8D%E6%B5%B7%E5%9F%9F%E5%9C%B0%E5%9B%BE%EF%BC%88%3Cspan%20id%3D%22KCMapName%22%3E%3C%2Fspan%3E%EF%BC%89%3C%2Fdiv%3E%3C%2Fdiv%3E%3C%2Fdiv%3E%3C%2Fdiv%3E%3C%2Fdiv%3E")).appendTo(document.body),
        maps = $(".KCmap").toArray().map((ele) => {
            $(ele).parent().data("randomID", window.parseInt(Math.random() * 1e7));
            return ele;
        });
    const topCalc = (ele) => {
        if (!ele.position() || !ele.offset()) {
            return -1;
        }
        return (ele.position().top + ele.offset().top) / 2;
    };
    let globalLock = -1;
    $("#closeKCMap").on("click", (_, ele) => {
        if (sessionStorage.getItem("KCMapClose") === "1") {
            floatElm.find(".KCMap").slideDown(370);
            sessionStorage.setItem("KCMapClose", "0");
            $(ele).css("transform", "rotate(0)");
        } else {
            floatElm.find(".KCMap").slideUp(370);
            sessionStorage.setItem("KCMapClose", "1");
            $(ele).css("transform", "rotate(-225deg)");
        }
    });
    if (sessionStorage.getItem("KCMapClose") === "1") {
        floatElm.find(".KCMap").hide();
        $("#closeKCMap").css("transform", "rotate(-225deg)");
    }
    $(window).on("scroll", () => {
        const windowTop = $(window).scrollTop();
        let flag = true;
        for (const ele of maps) {
            const self = $(ele);
            let nextHL = self.closest("#mw-content-text > .mw-parser-output > *").nextAll("h2").first();
            const prevHL = self.closest("#mw-content-text > .mw-parser-output > *").prevAll("h2").first(); // 这排序……
            if (nextHL.length === 0) {
                nextHL = $("#mw-content-text").nextAll(":visible").first();
            }
            if (topCalc(self) + self.height() < windowTop // 这里不用self.children('img')是一个workaround，更符合用户习惯
                && windowTop + $(window).height() / 3 < topCalc(nextHL)) {
                if (globalLock !== self.data("randomID")) {
                    globalLock = self.data("randomID");
                    if ([-1, self.data("randomID")].indexOf(globalLock) === -1) {
                        floatElm.stop(true, true);
                    }
                    globalLock = self.data("randomID");
                    floatElm.find("#KCMapName").text(prevHL.find(".mw-headline").clone().find(".mw-headline-number").remove().end().text().trim());
                    floatElm.find(".thumbinner").width(self.width());
                    floatElm.fadeIn(370);
                    floatElm.find(".KCMap").empty().append(self.clone());
                    floatElm.find("img").off("click").on("click", () => {
                        self.find("img").click();
                        return false;
                    });
                }
                flag = false;
                break;
            }
        }
        if (flag) {
            floatElm.fadeOut(370, () => {
                globalLock = -1;
            });
        }
    }).scroll();
}]);
// </pre>
