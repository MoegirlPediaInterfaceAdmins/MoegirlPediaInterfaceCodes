"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    $('.pageLang style[data-mw-deduplicate^="TemplateStyles:r"]').each((_, ele) => {
        ele.innerText = `\n${ele.innerText}`.replace(/(\n|,|})\.mw-parser-output #fake-mw-content-text(:not\(\[lang=[\da-z-*"]+)(\]\)) /ig, "$1#mw-content-text$2 i$3 > .mw-parser-output ").replace(/(\n|,|})\.mw-parser-output #fake-mw-content-text(\[lang=[\da-z-*"]+)(\]) /ig, "$1#mw-content-text$2 i$3 > .mw-parser-output ");
    });
}]);
