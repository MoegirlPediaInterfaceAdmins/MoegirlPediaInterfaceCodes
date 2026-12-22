"use strict";
$(() => {
    const href = mw.util.getUrl("Category:积压工作");
    const text = wgULS("积压工作", "積壓工作");
    for (const suffix of ["", "-sticky-header"]) {
        mw.util.addPortletLink(
            `p-personal${suffix}`,
            href,
            text,
            `pt-backlog${suffix}`,
            null,
            null,
            `#pt-mycontris${suffix}`,
        );
    }
});
