"use strict";
(window.RLQ ||= []).push([["mediawiki.base", "jquery", "ext.gadget.libIframePlayer", "ext.gadget.site-lib"], () => {
    try {
        const iframeHrefBase = "https://player.youku.com/embed/";
        const run = () => {
            $(".youku-video-container:not(.exec)").addClass("exec").each((_, ele) => {
                const { dataset } = ele;
                const id = dataset.id ?? "";
                const selfbox = $(ele);
                if (!/^[a-z\d]+={0,2}$/i.test(id)) {
                    $(ele).replaceWith($("<i/>").text(wgULS("id错误", "ID 錯誤")));
                    return;
                }
                const { title } = dataset;
                const parseLength = (raw, fallback, attrName) => {
                    const result = iframePlayer.validateLength(raw, fallback);
                    if (!result.valid) {
                        selfbox.removeAttr(attrName);
                    }
                    return result.value;
                };
                const height = parseLength(dataset.height, "404px", "data-height");
                const width = parseLength(dataset.width, "510px", "data-width");
                const maxHeight = parseLength(dataset.maxHeight, "100vh", "data-max-height");
                const maxWidth = parseLength(dataset.maxWidth, "100vw", "data-max-width");
                $("<a/>").attr("rel", "nofollow noreferrer noopener").addClass("external text").attr({
                    href: `https://v.youku.com/v_show/id_${id}.html`,
                    target: "_blank",
                }).text(title || wgULS(`Youku 视频：${id}`, `Youku 影片：${id}`)).prependTo(selfbox.find(".youku-title"));
                iframePlayer.mount(ele, {
                    mount: selfbox.find(".youku-iframe-container"),
                    src: `${iframeHrefBase}${id}`,
                    width,
                    height,
                    maxWidth,
                    maxHeight,
                    autoExpand: dataset.autoExpand === "true",
                    toggle: selfbox.find(".youku-toggle"),
                    sizeContainer: true,
                    iframeClass: "youku-iframe",
                    overlayClass: "youku-loading-overlay",
                    iframeAttrs: {
                        frameborder: 0,
                        scrolling: "no",
                    },
                });
            });
        };
        $(run);
        mw.hook("wikipage.content").add(run);
        $(window).on("load", run);
    } catch (e) {
        // eslint-disable-next-line prefer-template
        prompt(wgULS("YoukuVideo模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", "YoukuVideo模板執行出現問題，請複製以下內容並在提問求助區貼上以尋求協助："), navigator.userAgent + " : " + e + " " + e.stack.split("\n")[1].trim());
    }
}]);
