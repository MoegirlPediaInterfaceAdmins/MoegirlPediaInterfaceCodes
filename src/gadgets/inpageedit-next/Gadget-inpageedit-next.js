"use strict";

(() => {
    const isLoadedV2 = mw.loader.getState("ext.gadget.InPageEdit-v2") === "ready" || window.InPageEdit?.__loaded === true;
    if (isLoadedV2) {
        mw.notify("无法同时安装 InPageEdit v2 和 InPageEdit NEXT，请卸载其中之一。", {
            type: "warn",
        });
        return;
    }

    const officialRegistry = "https://registry.ipe.wiki/registry.v2.json";
    const coreOrigin = (async () => {
        try {
            // IPE-N 官方安装说明使用 cdn.jsdelivr.net；模块内的相对引用仍从同一源加载。
            return await libCachedCode.loadFirst(
                libCachedCode.jsDelivrURLs("https://cdn.jsdelivr.net/npm/@inpageedit/core@1.0.1/dist/index.js"),
                async (url) => {
                    await libCachedCode.loadScript(url, "module");
                    return new URL(url).origin;
                },
            );
        } catch (error) {
            console.error("[InPageEdit NEXT] 加载失败", error);
            return undefined;
        }
    })();
    // 同步登记默认设置，早于外部模块执行。
    (window.__IPE_MODULES__ ||= []).push({
        name: "moegirl-site-defaults",
        apply: (ctx) => {
            ctx.inject(["market"], async (marketCtx) => {
                const { market, preferences } = marketCtx;
                // 使用市场自身的请求、校验和缓存。已有自定义镜像时不接管。
                if (market.fetchUrlOf(officialRegistry) !== officialRegistry) {
                    return;
                }
                try {
                    await market.getRegistry(officialRegistry);
                } catch {
                    // 等核心确认加载成功，再复用该 CDN，不回到可能已失败的主域。
                    const origin = await coreOrigin;
                    if (origin && marketCtx.scope.isActive && market.fetchUrlOf(officialRegistry) === officialRegistry) {
                        preferences.setDefaults("market", { registryMirror: `${origin}/gh/inpageedit/plugin-registry@dist/registry.v2.json` });
                        await market.reconcile();
                    }
                }
            });
            // 预装页面操作插件，在原生编辑按钮旁提供快速编辑入口。
            // 保持官方索引作为插件身份；镜像只影响实际取文件的地址。
            ctx.preferences.setDefaults("marketPlugins", {
                [`${officialRegistry}#page-action-quick-edit`]: {},
            });
        },
    });
})();
