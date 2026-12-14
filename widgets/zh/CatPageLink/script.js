"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    if (window.navigator.userAgent.toLowerCase().indexOf("mobile") !== -1) {
        console.debug("移动版不适用分类重整");
    } else if (!mw.config.get("widgetCatPageLink")) {
        mw.config.set("widgetCatPageLink", "on");
        $(() => {
            let $catlist = $("#mw-subcategories");
            const $catctx = $catlist.parent(),
                $catpages = $("#mw-pages"),
                $impcats = $(decodeURIComponent("%3Cdiv%2F%3E"), {
                    "class": "mw-category-important mw-category-group",
                }).append(decodeURIComponent("%3Ch3%20style%3D%22font-weight%3A%20normal%3B%22%3E%E9%87%8D%E8%A6%81%E9%A1%B5%E9%9D%A2%3C%2Fh3%3E%3Cul%3E%3C%2Ful%3E")),
                impTitle = [],
                catLength = $catlist.find("li").length,
                catpageLen = $catpages.find("li").length;
            const ltrCharCode = 8206,
                ltrRegExp = new RegExp(String.fromCharCode(ltrCharCode), "g");
            if (!catLength || !catpageLen) {
                return;
            }
            $catlist.find("h2").text("子分类和子页面");
            $catlist.find("p:first").text(`本分类有${catLength}个子分类和${catpageLen}个子页面`);
            $("#CatPageLinkDataSet span").each(function () {
                impTitle.push($(this).text().replace(/\s/g, "").replace(ltrRegExp /* mdzz,gtmd ltr code */, ""));
            });
            if ($catlist.find(".mw-category-group")[0]) {
                $catlist.find(".mw-category-group").each(function () {
                    $(this).attr("data-index", $(this).find("h3").text());
                });
            } else {
                $(decodeURIComponent("%3Cdiv%2F%3E"), { "class": "mw-category" }).append($catlist.find(".mw-content-ltr").children()).appendTo($catlist.find(".mw-content-ltr")).find("h3").each(function () {
                    const group = $(decodeURIComponent("%3Cdiv%2F%3E"), { "class": "mw-category-group" });
                    $(this).before(group);
                    group.prepend($(this).next()).prepend($(this)).attr("data-index", $(this).text());
                });
                $catlist = $("#mw-subcategories");
            }
            $catpages.find("h3").each(function () {
                const index = $(this).text();
                const items = $(this).next().find("li");
                const groups = $catlist.find(".mw-category-group");
                const existing = groups.filter((_, group) => group.dataset.index === index);
                if (existing.length) {
                    existing.find("ul").append(items);
                } else {
                    const group = $("<div>", { "class": "mw-category-group" }).attr("data-index", index);
                    group.append($("<h3>").text(index), $("<ul>").append(items));
                    $catlist.find(".mw-category").append(group);
                }
            }).end().remove();
            $catlist.find("li").each(function () {
                $(this).attr("data-title", $(this).find("a:first").text());
            });
            const sortedGroups = $catlist.find(".mw-category-group").get().sort((a, b) => a.dataset.index.localeCompare(b.dataset.index));
            $catlist.find(".mw-category").append(sortedGroups);
            impTitle.forEach((v) => {
                const needCheckFlag = v.endsWith("#");
                const title = v.replace(/#$/, "");
                const target = $catlist.find("li[data-title]").filter((_, item) => item.dataset.title === title);
                target.appendTo($impcats.find("ul"));
                if (needCheckFlag) {
                    const clone = target.clone();
                    clone.find("a").remove();
                    if (/\d/.test(clone.text())) {
                        target.css({
                            "font-size": "1.5em",
                            "font-weight": "bold",
                            "text-decoration": "underline",
                        });
                    }
                }
            });
            $("#mw-subcategories .mw-category-group").each(function () {
                if (!$(this).find("li")[0]) {
                    $(this).remove();
                }
            });
            if ($impcats.find("li")[0]) {
                $catlist.find(".mw-content-ltr").before($impcats).before(decodeURIComponent("%3Chr%3E"));
            }
            $catctx.addClass("catPageLink");
        });
    }
}]);
