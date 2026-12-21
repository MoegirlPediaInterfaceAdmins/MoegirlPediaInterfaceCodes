"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.libIframePlayer"], () => {
    const sizes = new Map();
    const fetchSize = async (id) => {
        try {
            // 只获取官方 oEmbed 的尺寸，不使用它返回的 HTML。
            const { width, height } = await $.ajax({
                url: "https://vimeo.com/api/oembed.json",
                data: { url: `https://vimeo.com/${id}` },
                dataType: "json",
                timeout: 4000,
            }) ?? {};
            if (!(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0)) {
                return null;
            }
            return { width, height };
        } catch {
            return null;
        }
    };
    const getSize = (id) => {
        if (!sizes.has(id)) {
            sizes.set(id, fetchSize(id));
        }
        return sizes.get(id);
    };

    mw.hook("wikipage.content").add(($content) => {
        const selector = ".widget-vimeo-embed:not(.exec)";
        $content.find(selector).addBack(selector).addClass("exec").each((_, element) => {
            let videoId, width, height;
            try {
                videoId = decodeURIComponent(element.dataset.videoId ?? "");
                width = decodeURIComponent(element.dataset.width ?? "");
                height = decodeURIComponent(element.dataset.height ?? "");
            } catch {
                return;
            }
            const id = videoId;
            if (!/^\d+$/.test(id)) {
                return;
            }
            const trimmedWidth = width.trim();
            const trimmedHeight = height.trim();
            // 合法百分比要交给库的流式 stage：默认 stage 是 fit-content，只靠 iframe 属性的百分比会按收缩后的 stage 计算而塌缩。
            // 模板以 urlencode 输出参数，这里的值已经 decodeURIComponent 还原。
            const fluidWidth = /^\d+(?:\.\d+)?%$/.test(trimmedWidth) ? { width: trimmedWidth } : {};
            const player = iframePlayer.mount(element, {
                src: `https://player.vimeo.com/video/${id}?title=0&byline=0&portrait=0&transparent=0`,
                iframeClass: "vimeo-iframe",
                overlayClass: "vimeo-loading-overlay",
                ...fluidWidth,
                // 尺寸沿用迁移前的 HTML 属性写法：显式 0 保持为 0，默认 400×300 也由属性提供；写成内联 CSS 会覆盖属性。
                iframeAttrs: {
                    title: "Vimeo",
                    webkitallowfullscreen: "",
                    width: trimmedWidth || "400",
                    height: trimmedHeight || "300",
                },
            });
            // 尺寸查询不放进 preload：先按 400×300 开始加载，oEmbed 返回后只调整比例，不重载 iframe。
            if (!trimmedWidth && !trimmedHeight) {
                void (async () => {
                    const size = await getSize(id);
                    if (size) {
                        // 清除兜底内联高度，交由 .vimeo-auto-ratio 的 height: auto 与 aspect-ratio 接管。
                        player.iframe.style.height = "";
                        player.iframe.style.aspectRatio = `${size.width} / ${size.height}`;
                        player.iframe.classList.add("vimeo-auto-ratio");
                    }
                })();
            }
        });
    });
}]);
