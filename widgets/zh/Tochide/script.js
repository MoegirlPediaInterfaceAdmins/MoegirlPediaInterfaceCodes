"use strict";
window.RLQ ||= [];
window.RLQ.push(async () => {
    if (mw.config.get("skin") === "moeskin") {
        return;
    }
    await mw.loader.using("mediawiki.toc");
    const toc = $(".toc").addClass("tochidden Tochide");
    toc.find("ul").eq(0).hide();
    toc.find(".togglelink").text(mw.msg("showtoc"));
});
