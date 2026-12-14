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
                const index = $(this).text(),
                    $cat = $(this).next(),
                    $slt = $catlist.find(`.mw-category-group[data-index="${index}"]`);
                if ($slt[0]) {
                    $slt.find("ul").append($cat.find("li"));
                } else { $catlist.find(".mw-category").append(decodeURIComponent("%3Cdiv%20class%3D%22mw-category-group%22%20data-index%3D%22") + index + decodeURIComponent("%22%3E%3Ch3%3E") + index + decodeURIComponent("%3C%2Fh3%3E%3Cul%3E%3C%2Ful%3E%3C%2Fdiv%3E")).find(`.mw-category-group[data-index="${index}"]`).find("ul").append($cat.find("li")); }
            }).end().remove();
            $catlist.find("li").each(function () {
                $(this).attr("data-title", $(this).find("a:first").text());
            });
            $catlist.find(".mw-category-group").sort((a, b) => a.dataset.index.localeCompare(b.dataset.index)).appendTo($catlist.find(".mw-category"));
            impTitle.forEach((v) => {
                const needCheckFlag = v.endsWith("#");
                const target = $catlist.find(`li[data-title="${v.replace(/#$/, "")}"]`);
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
                $catlist.find(".mw-content-ltr").before($impcats.sort((a, b) => a.dataset.title.localeCompare(b.dataset.title))).before(decodeURIComponent("%3Chr%3E"));
            }
            $catctx.addClass("catPageLink");
        });
    }
}]);
