"use strict";
$(() => {
    mw.loader.addStyleTag(`#pt-mycontris > a::after,
    #pt-mycontris-sticky-header > a::after {
        content: "(${mw.config.get("wgUserEditCount")})";
        margin-left: .1em;
    }`);
});
