"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.libIframePlayer"], () => {
    const run = () => {
        $(".qqVideo:not(.exec)").addClass("exec").each((_, ele) => {
            if (!ele.dataset.id) {
                ele.classList.add("error");
                ele.innerText = "Template:QQVideo: id 未设置！";
                return;
            }
            const width = iframePlayer.validateLength(ele.dataset.width, "480px").value;
            const height = iframePlayer.validateLength(ele.dataset.height, "400px").value;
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
