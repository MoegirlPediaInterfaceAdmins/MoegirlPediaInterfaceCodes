"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base", "ext.gadget.libIframePlayer"], () => {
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
                width: iframePlayer.validateLength(width, "625px").value,
                height: iframePlayer.validateLength(height, "350px").value,
                iframeClass: "youtube-iframe",
                overlayClass: "youtube-loading-overlay",
                iframeAttrs: {
                    title: "YouTube",
                },
            });
        });
    });
}]);
