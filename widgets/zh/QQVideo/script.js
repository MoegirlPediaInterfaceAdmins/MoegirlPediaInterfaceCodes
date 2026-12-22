"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.libIframePlayer", "ext.gadget.site-lib"], () => {
    // 迁移前模板给出的合法 CSS 值（如 calc(100% - 20px)）会原样交给浏览器，这里保持该行为；其余交给公共库补 px 或回退。
    const cssDimension = (property, raw, fallback) => {
        const value = raw?.trim() ?? "";
        return value && globalThis.CSS?.supports?.(property, value)
            ? value
            : iframePlayer.validateLength(value, fallback).value;
    };
    const run = () => {
        $(".qqVideo:not(.exec)").addClass("exec").each((_, ele) => {
            if (!ele.dataset.id) {
                ele.classList.add("error");
                ele.innerText = wgULS("Template:QQVideo: id 未设置！", "Template:QQVideo: ID 未設定！");
                return;
            }
            const width = cssDimension("width", ele.dataset.width, "480px");
            const height = cssDimension("height", ele.dataset.height, "400px");
            iframePlayer.mount(ele, {
                src: `https://v.qq.com/txp/iframe/player.html?vid=${encodeURIComponent(ele.dataset.id)}`,
                width,
                height,
                iframeClass: "qqVideo-iframe",
                overlayClass: "qqVideo-loading-overlay",
                iframeAttrs: {
                    allowFullScreen: "true",
                },
            });
        });
    };
    $(() => {
        run();
        mw.hook("wikipage.content").add(run);
    });
}]);
