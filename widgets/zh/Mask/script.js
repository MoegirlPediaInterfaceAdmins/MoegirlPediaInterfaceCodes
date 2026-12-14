"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery"], () => {
    $(() => {
        const root = $("#mw-content-text")[0];
        let propertyName = "mask-image";
        if (window.CSS && typeof CSS.supports === "function") {
            if (CSS.supports("mask-image", "none")) {
                propertyName = "mask-image";
            } else if (CSS.supports("-webkit-mask-image", "none")) {
                propertyName = "-webkit-mask-image";
            }
        }
        $(".applyMask").each((_, ele) => {
            try {
                const target = Array.from(root.querySelectorAll(ele.dataset.target.split(",").map((s) => `:scope ${s.trim()}`).join(", ")));
                if (target.length === 0) {
                    return;
                }
                const url = new URL(ele.dataset.url, location.origin);
                if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port
                    || !/^(?:img|storage)\.moegirl\.org(?:\.cn)?$/.test(url.hostname)) {
                    return;
                }
                url.protocol = "https:";
                $(target).css(propertyName, `url(${JSON.stringify(url.href)})`);
            } catch (e) {
                $(ele).show().text(`Mask模板发生错误：${e} ${e.stack?.split("\n")[1]?.trim() || ""}`);
            }
        });
    });
}]);
