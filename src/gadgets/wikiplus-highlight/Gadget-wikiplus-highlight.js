"use strict";
(async () => {
    if (mw.config.get("wgIsArticle") && mw.config.get("wgAction") === "view") {
        try {
            await libCachedCode.loadFirst(
                libCachedCode.jsDelivrURLs("https://testingcf.jsdelivr.net/npm/wikiplus-highlight@3.6.1/dist/main.min.js"),
                (url) => libCachedCode.injectCachedCode(url, "script"),
            );
        } catch (error) {
            console.error("[Wikiplus Highlight] 加载失败", error);
        }
    }
})();
