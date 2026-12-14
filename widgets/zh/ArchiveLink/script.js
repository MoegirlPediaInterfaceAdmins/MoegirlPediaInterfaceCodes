"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.util"], () => {
    const wgPageName = mw.config.get("wgPageName");
    const date = new Date(),
        nowYear = date.getFullYear(),
        nowMonth = date.getMonth() + 1;
    $(".archiveLink").each((_, that) => {
        if (!that.dataset.prefix || !that.dataset.year || that.dataset.monthStart === "" || /^[/\\]/.test(that.dataset.prefix)) {
            return;
        }
        const self = $(that);
        const year = +that.dataset.year,
            monthStart = +(that.dataset.monthStart ?? 1),
            monthEnd = +(that.dataset.monthEnd || 12),
            prefix = that.dataset.prefix;
        if (!Number.isInteger(year) || !Number.isInteger(monthStart) || !Number.isInteger(monthEnd)) {
            return;
        }
        self.empty();
        for (let i = 1; i < 13; i++) {
            const appendZero = i < 10 ? `0${i}` : i;
            const pagename = `${prefix}/存档/${year}年${appendZero}月`;
            const current = wgPageName.replace(/_/g, " ") === pagename.replace(/_/g, " ");
            const a = $(current ? "<span>" : "<a>").text(`${appendZero} `).attr("title", pagename);
            if (!current) {
                a.attr("href", mw.util.getUrl(pagename));
            }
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
            } else if (current) {
                a.css({
                    "letter-spacing": "-0.8px",
                    "font-weight": "bold",
                });
            }
            self.append(a);
        }
        self.append("月");
    });
}]);
