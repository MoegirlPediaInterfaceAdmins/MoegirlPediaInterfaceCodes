"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base"], () => {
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
            player.width = width.trim() || "400";
            player.height = height.trim() || "300";
            element.append(player);
        });
    });
}]);
