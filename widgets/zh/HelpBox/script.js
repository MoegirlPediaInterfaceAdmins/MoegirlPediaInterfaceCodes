"use strict";
(window.RLQ ||= []).push(() => {
    mw.loader.implement("widgetHelpBox", ($) => {
        const table = $("table.helpBox:first");
        const namespace = mw.config.get("wgNamespaceNumber");
        if (!table.length || $("#helpBox").length || +namespace === 2 || +namespace === 10 && +mw.config.get("wgArticleId") !== 100281) {
            return;
        }

        const makeSpace = () => $("<div>", { "class": "helpBoxSpace" });
        const headings = $("#mw-content-text > .mw-parser-output > h2");
        const toc = $("#toc");
        const fourthChildHeading = headings.filter(":nth-child(4)");

        if (toc.length) {
            toc.before(makeSpace());
        } else if (fourthChildHeading.length) {
            fourthChildHeading.before(makeSpace());
        } else {
            $(".infoBox").each((_, box) => {
                const element = $(box);
                if (!element.next().find(".infoBoxContent").length) {
                    element.after(makeSpace());
                }
            });
        }

        const space = headings.length ? headings.first().prevAll(".helpBoxSpace").first() : $(".helpBoxSpace").first();
        if (space.length) {
            space.attr("id", "helpBox");
            table.appendTo(space);
        }
    });
});
