"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base"], () => {
    const dimension = (value, fallback) => {
        const number = Number(value);
        return Boolean(value?.trim()) && Number.isInteger(number) && number >= 0 && number <= 0xFFFFFFFF ? number : fallback;
    };
    mw.hook("wikipage.content").add(($content) => {
        const selector = ".widget-youtube-embed";
        $content.find(selector).addBack(selector).each((_, element) => {
            if (element.firstElementChild) {
                return;
            }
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
            const player = document.createElement("iframe");
            player.src = isPlaylist
                ? `https://www.youtube.com/embed/?listType=playlist&list=${id}`
                : `https://www.youtube.com/embed/${id}`;
            player.allowFullscreen = true;
            player.style.border = "0";
            player.title = "YouTube";
            player.width = dimension(width, 625);
            player.height = dimension(height, 350);
            element.append(player);
        });
    });
}]);
