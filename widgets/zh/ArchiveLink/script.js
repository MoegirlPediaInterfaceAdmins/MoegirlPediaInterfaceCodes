"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const wgPageName = mw.config.get("wgPageName");
    const date = new Date(),
        nowYear = date.getFullYear(),
        nowMonth = date.getMonth() + 1;
    $(".archiveLink").each((_, that) => {
        if (!that.dataset.prefix || !that.dataset.year || that.dataset.monthStart === "") {
            return;
        }
        const self = $(that);
        const year = +that.dataset.year,
            monthStart = +that.dataset.monthStart,
            monthEnd = +(that.dataset.monthEnd.length > 0 ? that.dataset.monthEnd : 12),
            prefix = that.dataset.prefix;
        self.empty();
        for (let i = 1; i < 13; i++) {
            const a = $("<a/>"),
                appendZero = i < 10 ? `0${i}` : i;
            const pagename = `${prefix}/存档/${year}年${appendZero}月`;
            a.text(`${appendZero} `).attr({
                title: pagename,
                href: `${mw.config.get("wgServer")}${mw.config.get("wgScriptPath")}/${pagename}`,
            });
            if (i < monthStart || i > monthEnd || year === nowYear && i > nowMonth || year > nowYear) {
                a.css({
                    speak: "none",
                    visibility: "hidden",
                    color: "transparent",
                });
            }
            if (!wgPageName.includes("/存档/")) {
                if (year === nowYear && i === nowMonth) {
                    a.css({
                        "text-decoration": "none",
                        "font-style": "italic",
                    });
                }
            } else if (wgPageName.replace(/_/g, " ") === pagename.replace(/_/g, " ")) {
                a.css({
                    "letter-spacing": "-0.8px",
                    "font-weight": "bold",
                });
                self.append(a[0].outerHTML.trim().replace(/^<a /, "<span ").replace(/<\/a>$/, "</span>"));
                continue;
            }
            self.append(a);
        }
        self.append("月");
    });
}]);
