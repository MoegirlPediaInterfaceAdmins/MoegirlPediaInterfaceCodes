"use strict";
(window.RLQ ||= []).push([["mediawiki.base", "jquery", "ext.gadget.libIframePlayer", "ext.gadget.site-lib"], () => {
    try {
        const iframeHrefBase = "https://www.acfun.cn/player/";
        const run = () => {
            $(".acfun-video-container:not(.exec)").addClass("exec").each((_, ele) => {
                const { dataset } = ele;
                const _id = dataset.id ?? "";
                const selfbox = $(ele);
                let prefix;
                if (/^(?:ac)?\d{1,9}$/i.test(_id)) {
                    prefix = {
                        href: "ac",
                        iframe: "ac",
                    };
                } else {
                    $(ele).replaceWith($("<i/>").text(wgULS("id错误", "ID 錯誤")));
                    return;
                }
                const id = _id.replace(/^ac/i, "");
                let page = parseInt(+(dataset.page || 1));
                if (isNaN(page) || page < 1) {
                    page = 1;
                }
                const { title } = dataset;
                const parseLength = (raw, fallback, attrName) => {
                    const result = iframePlayer.validateLength(raw, fallback);
                    if (!result.valid) {
                        selfbox.removeAttr(attrName);
                    }
                    return result.value;
                };
                const height = parseLength(dataset.height, "441px", "data-height");
                const width = parseLength(dataset.width, "665px", "data-width");
                const maxHeight = parseLength(dataset.maxHeight, undefined, "data-max-height");
                const maxWidth = parseLength(dataset.maxWidth, undefined, "data-max-width");
                $("<a/>").attr("rel", "nofollow noreferrer noopener").addClass("external text").attr({
                    href: `https://www.acfun.cn/v/${prefix.href}${id}_${page}`,
                    target: "_blank",
                }).text((title || prefix.href + id) + ([0, 1].includes(page) ? ` (${page})` : ""))
                    .prependTo(selfbox.find(".acfun-title"));
                iframePlayer.mount(ele, {
                    mount: selfbox.find(".acfun-iframe-container"),
                    src: `${iframeHrefBase + prefix.iframe}${id}`,
                    width,
                    height,
                    maxWidth,
                    maxHeight,
                    autoExpand: dataset.autoExpand === "true",
                    toggle: selfbox.find(".acfun-toggle"),
                    sizeContainer: true,
                    iframeClass: "acfun-iframe",
                    overlayClass: "acfun-loading-overlay",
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
        prompt(wgULS("AcfunVideo模板执行出现问题，请复制以下内容并在提问求助区处粘贴寻求帮助：", "AcfunVideo模板執行出現問題，請複製以下內容並在提問求助區貼上以尋求協助："), navigator.userAgent + " : " + e + " " + e.stack.split("\n")[1].trim());
    }
}]);
