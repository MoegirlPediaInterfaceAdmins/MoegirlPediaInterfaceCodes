"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    const logoData = document.getElementById("wglogo")?.dataset;
    if (!logoData?.backgroundImage) {
        return;
    }
    let url;
    try {
        url = new URL(logoData.backgroundImage, document.baseURI);
    } catch {
        return;
    }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port
        || url.origin !== location.origin && !/^(?:img|storage|commons|zh|mzh)\.moegirl\.org(?:\.cn)?$/.test(url.hostname)) {
        return;
    }
    url.protocol = "https:";
    const logo = $("#p-logo a.mw-wiki-logo"),
        styleSheet = {
            "background-image": `url(${JSON.stringify(url.href)})`,
            "background-color": "rgba(255,255,255,0.73)",
        };
    if (logoData.backgroundSize && logoData.backgroundSize !== "false") {
        styleSheet["background-size"] = logoData.backgroundSize;
    }
    if (/^-?\d+px -?\d+px$/.test(logoData.backgroundPosition)) {
        styleSheet["background-position"] = logoData.backgroundPosition;
    }
    logo.css(styleSheet);
}]);
