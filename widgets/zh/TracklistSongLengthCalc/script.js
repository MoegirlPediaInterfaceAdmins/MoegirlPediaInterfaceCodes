"use strict";
(window.RLQ ||= []).push([
    [
        "mediawiki.base",
        "jquery",
    ],
    async () => {
        await $.ready;
        for (const element of document.querySelectorAll(".tracklist")) {
            const target = element.querySelector(".total_length");
            if (!target) {
                continue;
            }
            let total = 0;
            for (const songElement of element.querySelectorAll(".tracklist-length")) {
                const text = songElement.textContent.trim();
                const match = text.match(/(?:(\d+):)?(\d+):(\d+)/);
                if (!match) {
                    continue;
                }
                const [, hours = "0", minutes, seconds] = match;
                total += +hours * 3600 + +minutes * 60 + +seconds;
            }
            const min = Math.floor(total / 60);
            const sec = (total % 60).toString().padStart(2, "0");
            target.textContent = `${min}:${sec}`;
        }
    },
]);
