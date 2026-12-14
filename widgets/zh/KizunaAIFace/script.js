"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", async () => {
    if (Math.random() < 0.7) {
        const KizunaAIFaceUp = "https://storage.moegirl.org.cn/moegirl/commons/0/0f/KizunaAIFaceUp.png";
        const KizunaAIFaceDown = "https://storage.moegirl.org.cn/moegirl/commons/9/9a/KizunaAIFaceDown.png";
        const loaded = await Promise.all([KizunaAIFaceUp, KizunaAIFaceDown].map((src) => new Promise((res) => {
            const image = new Image();
            image.addEventListener("load", () => res(true));
            image.addEventListener("error", () => res(false));
            image.src = src;
        })));
        if (!loaded.every(Boolean)) {
            return;
        }
        const KizunaAI = $("<div/>");
        KizunaAI.width(0).height(0).css({
            position: "fixed",
            "max-width": "80vw",
            "max-height": "80vh",
            right: "0",
            bottom: "0",
            "z-index": "99999",
            "background-image": `url(${KizunaAIFaceUp})`,
            "background-size": "cover",
        });
        const temp = $("<div/>");
        temp.css({
            "z-index": "-99999",
            top: "101vh",
            left: "101vw",
            position: "fixed",
            width: "1vw",
            height: "1vh",
        });
        $("body").append(temp).append(KizunaAI);
        const KizunaAIWidth = 744;
        const KizunaAIHeight = 825;
        const KizunaAISetSize = (size) => {
            const windowDirection = temp.width() < temp.height();
            KizunaAI.css(windowDirection ? "width" : "height", `${size}v${windowDirection ? "w" : "h"}`);
            KizunaAI[windowDirection ? "height" : "width"](KizunaAI[windowDirection ? "width" : "height"]() * (windowDirection ? KizunaAIWidth : KizunaAIHeight) / (windowDirection ? KizunaAIHeight : KizunaAIWidth));
        };
        let KizunaAISize = 0;
        let KizunaAITouchTimes = 0;
        let KizunaAIDirection = "bigger";
        let KizunaAIDownTimeout = -1;
        let KizunaAIDOwnFlag = false;
        KizunaAI.on("mousedown touchstart", () => {
            KizunaAITouchTimes++;
            KizunaAI.css("background-image", `url(${KizunaAIFaceDown})`);
            if (KizunaAITouchTimes >= 3) {
                KizunaAIDirection = "smaller";
            } else {
                KizunaAIDOwnFlag = true;
            }
        });
        $(window).on("mouseup touchend", () => {
            if (KizunaAIDOwnFlag && KizunaAIDirection === "bigger") {
                if (KizunaAIDownTimeout > 0) {
                    clearTimeout(KizunaAIDownTimeout);
                }
                KizunaAIDownTimeout = setTimeout(() => {
                    if (KizunaAIDirection === "bigger") {
                        KizunaAI.css("background-image", `url(${KizunaAIFaceUp})`);
                    }
                    clearTimeout(KizunaAIDownTimeout);
                }, 50);
                KizunaAIDOwnFlag = false;
            }
        }).on("resize", () => {
            if (KizunaAIDirection === "bigger") {
                KizunaAISetSize(KizunaAISize);
            }
        });
        const timer = setInterval(() => {
            if (KizunaAIDirection === "bigger") {
                if (KizunaAISize < 80) {
                    KizunaAISize++;
                    KizunaAISetSize(KizunaAISize);
                }
            } else {
                if (KizunaAISize > 0) {
                    KizunaAISize--;
                    KizunaAI.css("background-image", `url(${KizunaAIFaceDown})`);
                    KizunaAISetSize(KizunaAISize);
                } else {
                    clearInterval(timer);
                    KizunaAI.hide();
                }
            }
        }, 50);
    }
}]);
