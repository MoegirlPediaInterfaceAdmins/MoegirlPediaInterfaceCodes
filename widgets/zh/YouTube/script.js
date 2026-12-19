"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.libIframePlayer"], () => {
    // 沿用迁移前的尺寸规则：非负整数（允许 0 与首尾空白，上限 0xFFFFFFFF），其余回退，不放宽公共库的校验。
    const dimension = (value, fallback) => {
        const number = +value;
        return !!value?.trim() && Number.isInteger(number) && number >= 0 && number <= 0xFFFFFFFF
            ? `${number}px`
            : fallback;
    };
    mw.hook("wikipage.content").add(($content) => {
        const selector = ".widget-youtube-embed:not(.exec)";
        $content.find(selector).addBack(selector).addClass("exec").each((_, element) => {
            let videoId, playlistId, mode, width, height;
            try {
                videoId = decodeURIComponent(element.dataset.videoId ?? "");
                playlistId = decodeURIComponent(element.dataset.playlistId ?? "");
                mode = decodeURIComponent(element.dataset.mode ?? "");
                width = decodeURIComponent(element.dataset.width ?? "");
                height = decodeURIComponent(element.dataset.height ?? "");
            } catch {
                return;
            }
            const isPlaylist = mode === "playlist";
            const id = isPlaylist ? playlistId : videoId;
            if (!/^[\w-]+$/.test(id)) {
                return;
            }
            iframePlayer.mount(element, {
                src: isPlaylist
                    ? `https://www.youtube.com/embed/?listType=playlist&list=${id}`
                    : `https://www.youtube.com/embed/${id}`,
                width: dimension(width, "625px"),
                height: dimension(height, "350px"),
                iframeClass: "youtube-iframe",
                overlayClass: "youtube-loading-overlay",
                iframeAttrs: {
                    title: "YouTube",
                },
            });
        });
    });
}]);
