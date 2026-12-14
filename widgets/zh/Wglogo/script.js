"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const logoData = $("#wglogo")[0].dataset,
        logo = $("#p-logo a.mw-wiki-logo"),
        styleSheet = {
            "background-image": `url(${logoData.backgroundImage})`,
            "background-color": "rgba(255,255,255,0.73)",
        };
    if (logoData.backgroundSize !== "" && logoData.backgroundSize !== "false") {
        styleSheet["background-size"] = logoData.backgroundSize;
    }
    if (/-?\d+px -?\d+px/.test(logoData.backgroundPosition)) {
        styleSheet["background-position"] = logoData.backgroundPosition;
    }
    logo.css(styleSheet);
}]);
