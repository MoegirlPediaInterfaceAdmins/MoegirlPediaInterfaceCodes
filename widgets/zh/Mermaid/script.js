"use strict";
(() => {
    if (window.__mwWidgetMermaidInitialized) {
        return;
    }
    window.__mwWidgetMermaidInitialized = true;

    (window.RLQ ||= []).push([
        ["jquery", "mediawiki.base", "ext.gadget.libCachedCode", "ext.gadget.site-lib"],
        () => {
            const MERMAID_LIB_URL = "https://testingcf.jsdelivr.net/npm/mermaid@13.0.0/dist/mermaid.min.js";
            const CONTAINER_SELECTOR = "pre.mermaid";

            const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
            const isDarkMode = () => {
                const classes = document.documentElement.classList;
                return classes.contains("dark") || classes.contains("skin-theme-clientpref-night")
                    || classes.contains("skin-theme-clientpref-os") && darkQuery.matches;
            };
            const getTheme = () => isDarkMode() ? "dark" : "default";
            const diagrams = new WeakMap();
            let theme = getTheme();
            let revision = 0;
            let initializedTheme;

            let pendingRequest;
            const requestMermaid = async () => {
                await libCachedCode.loadFirst(libCachedCode.jsDelivrURLs(MERMAID_LIB_URL), (url) => libCachedCode.injectCachedCode(url, "script", undefined, { revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 }));

                return window.mermaid;
            };

            const loadMermaid = async () => {
                const request = pendingRequest ??= { promise: requestMermaid() };
                try {
                    return await request.promise;
                } catch (error) {
                    if (pendingRequest === request) {
                        pendingRequest = undefined;
                    }
                    throw error;
                }
            };

            const render = async (containers) => {
                if (!containers.length) {
                    return;
                }
                const generation = revision;
                for (const ele of containers) {
                    if (!diagrams.has(ele)) {
                        diagrams.set(ele, ele.textContent ?? "");
                    }
                    ele.setAttribute("data-mermaid-status", "pending");
                }

                let mermaid;
                try {
                    mermaid = await loadMermaid();
                    if (generation !== revision) {
                        return;
                    }
                    if (initializedTheme !== theme) {
                        mermaid.initialize({ startOnLoad: false, theme, securityLevel: "strict" });
                        initializedTheme = theme;
                    }
                } catch (e) {
                    if (generation !== revision) {
                        return;
                    }
                    console.error("[Widget-Mermaid] Failed to load mermaid library", e);
                    for (const ele of containers) {
                        ele.setAttribute("data-mermaid-status", "error");
                    }
                    return;
                }

                await Promise.all(containers.map(async (ele) => {
                    try {
                        const { svg } = await mermaid.render(
                            `mermaid-widget-${Math.random().toString(36).slice(2)}`,
                            diagrams.get(ele),
                        );
                        if (generation !== revision) {
                            return;
                        }
                        const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
                        const root = doc.documentElement;
                        if (root.localName !== "svg" || root.namespaceURI !== "http://www.w3.org/2000/svg") {
                            throw new Error("Mermaid did not return a valid SVG");
                        }
                        ele.replaceChildren(document.importNode(root, true));
                        ele.setAttribute("data-mermaid-status", "done");
                    } catch (e) {
                        if (generation !== revision) {
                            return;
                        }
                        console.error("[Widget-Mermaid] Failed to render diagram", e);
                        ele.setAttribute("data-mermaid-status", "error");
                        const errorTip = document.createElement("div");
                        errorTip.className = "mw-message-box mw-message-box-error";
                        errorTip.setAttribute("role", "alert");
                        errorTip.textContent = wgULS(
                            "Mermaid 图表渲染失败，请检查图表定义语法。",
                            "Mermaid 圖表渲染失敗，請檢查圖表定義語法。",
                        );
                        ele.after(errorTip);
                    }
                }));
            };

            mw.hook("wikipage.content").add(($content) => render($content.find(CONTAINER_SELECTOR).toArray()
                .filter((ele) => !ele.dataset.mermaidStatus)));

            const updateTheme = () => {
                const next = getTheme();
                if (next === theme) {
                    return;
                }
                theme = next;
                revision++;
                void render([...document.querySelectorAll(CONTAINER_SELECTOR)]
                    .filter((ele) => diagrams.has(ele) && ele.dataset.mermaidStatus !== "error"));
            };
            new MutationObserver(updateTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
            darkQuery.addEventListener("change", updateTheme);
        },
    ]);
})();
