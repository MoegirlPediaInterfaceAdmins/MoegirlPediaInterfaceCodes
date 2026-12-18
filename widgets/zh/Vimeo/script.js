"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base"], () => {
    const sizes = new Map();
    const getSize = (id) => {
        if (!sizes.has(id)) {
            // 只获取官方 oEmbed 的尺寸，不使用它返回的 HTML。
            const size = Promise.resolve($.ajax({
                url: "https://vimeo.com/api/oembed.json",
                data: { url: `https://vimeo.com/${id}` },
                dataType: "json",
                timeout: 4000,
            })).then(({ width, height } = {}) => {
                if (!(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0)) {
                    return null;
                }
                return { width, height };
            }).catch(() => null);
            sizes.set(id, size);
        }
        return sizes.get(id);
    };

    mw.hook("wikipage.content").add(($content) => {
        const selector = ".widget-vimeo-embed";
        $content.find(selector).addBack(selector).each((_, element) => {
            if (element.firstElementChild) {
                return;
            }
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
            const player = document.createElement("iframe");
            player.src = `https://player.vimeo.com/video/${id}?title=0&byline=0&portrait=0&transparent=0`;
            player.allowFullscreen = true;
            player.setAttribute("webkitallowfullscreen", "");
            player.style.border = "none";
            player.title = "Vimeo";
            width = width.trim();
            height = height.trim();
            player.width = width || "400";
            player.height = height || "300";
            element.append(player);
            if (!width && !height) {
                void getSize(id).then((size) => {
                    if (size) {
                        player.style.aspectRatio = `${size.width} / ${size.height}`;
                        player.classList.add("vimeo-auto-ratio");
                    }
                });
            }
        });
    });
}]);
