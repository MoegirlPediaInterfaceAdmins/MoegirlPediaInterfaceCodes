/* global marked */
"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", async () => {
    const GHIACodeBody = document.getElementById("GHIACodeBody");
    if (GHIACodeBody) {
        await mw.loader.using("ext.gadget.libCachedCode");
        await libCachedCode.injectCachedCode("https://npm.elemecdn.com/marked/marked.min.js", "script");
        GHIACodeBody.innerHTML = marked.parse(GHIACodeBody.innerHTML.replace(/↩/g, "\n").replace(/📧/g, "@").replace(/✌/g, "'")).replaceAll("\n", "");
    }
}]);
