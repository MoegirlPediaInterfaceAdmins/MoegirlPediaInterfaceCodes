"use strict";

(() => {
    const isLoadedV2 = mw.loader.getState("ext.gadget.InPageEdit-v2") === "ready" || window.InPageEdit?.__loaded === true;
    if (isLoadedV2) {
        mw.notify("无法同时安装 InPageEdit v2 和 InPageEdit NEXT，请卸载其中之一。", {
            type: "warn",
        });
        return;
    }

    (window.__IPE_MODULES__ ||= []).push({
        name: "moegirl-site-defaults",
        apply: (ctx) => {
            // 预装页面操作插件，在原生编辑按钮旁提供快速编辑入口。
            ctx.preferences.setDefaults("marketPlugins", {
                "https://registry.ipe.wiki/registry.v2.json#page-action-quick-edit": {},
            });
            // 受缓存策略影响，本站用户界面语言（wgUserLanguage）固定为 zh，简繁只体现在变体（wgUserVariant）上：
            // 界面语言默认跟随变体，用户在 IPE 设置里另选语言时以用户的选择为准。
            const variant = mw.config.get("wgUserVariant");
            if (mw.config.get("wgUserLanguage") === "zh" && variant?.startsWith("zh-")) {
                ctx.preferences.setDefaults("i18n", { language: variant });
            }
        },
    });

    // InPageEdit NEXT
    document.body.append(
        Object.assign(document.createElement("script"), {
            src: "https://cdn.jsdelivr.net/npm/@inpageedit/core/dist/index.js",
            type: "module",
        }),
    );
})();
