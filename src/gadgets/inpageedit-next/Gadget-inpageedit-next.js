"use strict";

(() => {
    const isLoadedV2 = mw.loader.getState("ext.gadget.InPageEdit-v2") === "ready" || window.InPageEdit?.__loaded === true;
    if (isLoadedV2) {
        mw.notify("无法同时安装 InPageEdit v2 和 InPageEdit NEXT，请卸载其中之一。", {
            type: "warn",
        });
        return;
    }

    // 预装页面操作插件，在原生编辑按钮旁提供快速编辑入口。
    (window.__IPE_MODULES__ ||= []).push({
        name: "moegirl-site-defaults",
        apply: (ctx) => {
            ctx.preferences.setDefaults("marketPlugins", {
                "https://registry.ipe.wiki/registry.v2.json#page-action-quick-edit": {},
            });
        },
    });

    // InPageEdit NEXT
    document.body.append(
        Object.assign(document.createElement("script"), {
            src: "https://cdn.jsdelivr.net/npm/@inpageedit/core@1.0.1/dist/index.js",
            type: "module",
        }),
    );
})();
