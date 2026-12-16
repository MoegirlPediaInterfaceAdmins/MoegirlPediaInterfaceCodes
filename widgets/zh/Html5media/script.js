"use strict";
(window.RLQ ||= []).push([["jquery", "mediawiki.base"], () => {
    const dimension = (value, fallback) => {
        const number = Number(value);
        return Boolean(value?.trim()) && Number.isInteger(number) && number >= 0 && number <= 0xFFFFFFFF ? number : fallback;
    };
    mw.hook("wikipage.content").add(($content) => {
        const selector = ".widget-html5media-embed";
        $content.find(selector).addBack(selector).each((_, element) => {
            if (element.firstElementChild) {
                return;
            }
            let mediaUrl, width, height;
            try {
                mediaUrl = decodeURIComponent(element.dataset.mediaUrl ?? "");
                width = decodeURIComponent(element.dataset.width ?? "");
                height = decodeURIComponent(element.dataset.height ?? "");
            } catch {
                return;
            }
            let source;
            try {
                source = new URL(mediaUrl, document.baseURI);
            } catch {
                return;
            }
            if (!mediaUrl || !["http:", "https:"].includes(source.protocol) || source.username || source.password) {
                return;
            }
            const player = document.createElement("video");
            player.src = source.href;
            player.controls = true;
            player.preload = "metadata";
            player.setAttribute("loading", "lazy");
            player.width = dimension(width, 425);
            player.height = dimension(height, 355);
            element.append(player);
        });
    });
}]);
