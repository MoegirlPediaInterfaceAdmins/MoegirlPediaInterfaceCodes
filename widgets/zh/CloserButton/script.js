"use strict";
window.RLQ ||= [];
window.RLQ.push(() => {
    const process = () => {
        $(".closerButton .mw-collapsible-toggle").not("[data-closer-button-processed]").each(function () {
            const $toggle = $(this);
            $toggle.attr("data-closer-button-processed", "1").css("float", "none").appendTo($toggle.parent());
        });
    };
    const init = () => {
        process();
        const observer = new MutationObserver((mutations) => {
            if (mutations.some((mutation) => [...mutation.addedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE && (node.matches(".closerButton .mw-collapsible-toggle") || node.querySelector(".closerButton .mw-collapsible-toggle"))))) {
                process();
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }
});
