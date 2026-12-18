"use strict";
$(() => {
    if (mw.config.get("skin") === "vector-2022") {
        mw.util.addPortletLink(
            "p-personal",
            mw.util.getUrl("Category:积压工作"),
            wgULS("积压工作", "積壓工作"),
            "pt-backlog",
            null,
            null,
            "#pt-mycontris",
        );
    }
});
