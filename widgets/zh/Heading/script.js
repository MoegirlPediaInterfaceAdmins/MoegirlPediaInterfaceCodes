"use strict";
(window.RLQ ||= []).push(["jquery", () => {
    $(() => {
        const headings = $(".heading");
        const existing = $("#heading");
        const target = existing.length ? existing : $(".heading-widget-target").first();
        if (!target.length) {
            return;
        }
        if (!headings.length) {
            target.remove();
            return;
        }

        const animationDuration = 370;
        const list = $("<ol>", { id: "toccontent" });
        const toggle = $("<a>", { href: "#" }).text("隐藏");
        const title = $("<div>", { "class": "toctitle" })
            .append($("<h2>").text("目录"), $("<span>", { "class": "toctoggle" }).append(" [", toggle, "] "));
        target.attr("id", "heading").addClass("toc").append(title, list);
        headings.each((_, heading) => {
            const leading = heading.firstChild?.nodeType === Node.TEXT_NODE ? heading.firstChild.textContent.trim() : "";
            const label = (leading || heading.textContent).split(/[（）]/)[0].trim();
            const link = $("<a>", { href: "#" }).append($("<span>").text(label)).on("click", (event) => {
                event.preventDefault();
                $("html, body").animate({ scrollTop: $(heading).offset().top + 1 }, animationDuration);
            });
            list.append($("<li>").append(link));
        });
        toggle.on("click", (event) => {
            event.preventDefault();
            if (list.is(":hidden")) {
                list.slideDown(animationDuration);
                toggle.text("隐藏");
            } else {
                list.slideUp(animationDuration);
                toggle.text("显示");
            }
        });
    });
}]);
