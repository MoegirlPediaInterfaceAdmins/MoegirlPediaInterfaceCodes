"use strict";
// eslint-disable-next-line logical-assignment-operators
window.RLQ = window.RLQ || [];
window.RLQ.push(() => {
    /**
     * @return { HTMLElement[] }
     */
    const $$ = (selector) => selector === "body" ? [document.body] : [...document.body.querySelectorAll(selector)];
    /**
     * @type { Map<HTMLElement, { selector: string, regexp: RegExp }> }
     */
    const registry = new Map();
    let needRerun = true;
    const observer = new MutationObserver((mutationRecords) => {
        if (mutationRecords.find(({ target }) => !registry.has(target))) {
            needRerun = true;
        }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const run = () => {
        if (!needRerun) {
            return;
        }
        needRerun = false;
        for (const element of $$(".stringSearch:not(.stringSearchAdded)")) {
            element.classList.add("stringSearchAdded");
            if (registry.has(element)) {
                continue;
            }
            const selector = element.dataset.selector,
                search = element.dataset.search;
            if (!selector || !search) {
                continue;
            }
            try {
                if (selector !== "body") {
                    document.body.querySelector(selector);
                }
            } catch (e) {
                console.debug("widgetStringSearch", element, "search", e);
                continue;
            }
            try {
                if (/^\/.+\/[gimuy]*$/i.test(search)) {
                    const match = search.match(/^\/(.+)\/([gimuy]*)$/);
                    const pattern = match[1];
                    let flags = match[2].toLowerCase();
                    if (!/g/.test(flags)) {
                        flags += "g";
                    }
                    registry.set(element, { selector: selector, regexp: new RegExp(pattern, flags) });
                } else {
                    registry.set(element, { selector: selector, regexp: new RegExp(search, "g") });
                }
            } catch (e) {
                console.debug("widgetStringSearch", element, "regexp", e);
                continue;
            }
        }
        for (const [element, { selector, regexp }] of registry) {
            if (!document.body.contains(element)) {
                registry.delete(element);
                continue;
            }
            element.innerText = $$(selector).reduce((p, { innerText }) => p + (innerText.match(regexp) || []).length, 0);
        }
    };
    run();
    setInterval(run, 1000);
});
