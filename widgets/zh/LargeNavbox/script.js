"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    $(() => {
        $(".navbox.largeNavbox:not(.largeNavboxExeced)").each((_, ele) => {
            const self = $(ele);
            self.addClass("largeNavboxExeced");
            // Widget 内嵌脚本中的 HTML 字符串会被构建器折叠成标签，再被站内解析器处理。
            const button = document.createElement("span");
            button.className = "largeNavbox-toggle";
            const link = document.createElement("a");
            link.textContent = "全隐/全显";
            button.append("[", link, "]");
            self.find(".navbox-title").first().prepend(button);
            $(link).on("click", () => {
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
