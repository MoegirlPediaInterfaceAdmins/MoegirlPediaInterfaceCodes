"use strict";
window.RLQ ||= [];
window.RLQ.push(() => {
    mw.loader.implement("widgetSprites", ($) => {
        $(() => {
            $(".sprites").each(function () {
                const img = $(this).find("img").removeAttr("width").removeAttr("height");
                if (this.dataset.scalewidth) {
                    img.css("width", this.dataset.scalewidth);
                }
                if (this.dataset.link) {
                    $(this).css("cursor", "pointer").on("click", function () {
                        window.open(`/${encodeURIComponent(this.dataset.link)}`, "_blank", "noopener");
                    });
                }
            });
        });
    });
});
