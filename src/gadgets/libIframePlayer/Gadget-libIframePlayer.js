"use strict";
(() => {
    // 沿用既有播放器微件的兜底超时，避免第三方 iframe 被网络拦截时加载层一直遮挡页面。
    const FALLBACK_LOAD_TIMEOUT = 13070;
    const OVERLAY_FADE_DURATION = 370;
    // 减去 1px 边框误差的裕量，沿用 BilibiliVideo 原有计算方式。
    const EPSILON = 2.220446049250313e-16;
    const DEFAULT_ASPECT_RATIO = 16 / 9;
    // 665px 除以 0.73 约等于 911px，容器宽于此值时宽屏取 73%，避免过宽挤出视口。
    const DEFAULT_WIDESCREEN_MIN_WIDTH = 911;
    // 匹配带合法 CSS 长度单位的正数（不含前导正负号）。
    const CSS_LENGTH_PATTERN = /^(?:\d+|\d*\.\d+)(?:em|ex|ch|rem|vw|vh|vmin|vmax|cm|mm|Q|in|pc|pt|px|%)$/;
    // 匹配省略单位的正整数或正小数。
    const PURE_NUMBER_PATTERN = /^(?:\d+|\d*\.\d+)$/;

    const validateLength = (length, defaultValue) => {
        if (typeof length !== "string" || length.length === 0) {
            return { valid: false, value: defaultValue };
        }
        const parsedNumber = parseFloat(length.replace(/[a-z]+/i, ""));
        if (Number.isNaN(parsedNumber) || parsedNumber <= 0) {
            return { valid: false, value: defaultValue };
        }
        if (CSS_LENGTH_PATTERN.test(length)) {
            return { valid: true, value: length };
        }
        if (PURE_NUMBER_PATTERN.test(length)) {
            return { valid: true, value: `${length}px` };
        }
        return { valid: false, value: defaultValue };
    };

    let lazyLoadObserver = null;
    const loadHandlers = new WeakMap();

    const getObserver = () => {
        if (!lazyLoadObserver) {
            lazyLoadObserver = new IntersectionObserver((entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) {
                        continue;
                    }
                    const iframe = entry.target;
                    const onLoad = loadHandlers.get(iframe);
                    lazyLoadObserver.unobserve(iframe);
                    if (onLoad) {
                        loadHandlers.delete(iframe);
                        onLoad();
                    }
                }
            });
        }
        return lazyLoadObserver;
    };

    const widescreenInstances = new Set();
    let resizeBound = false;

    const ensureResizeListener = () => {
        if (resizeBound) {
            return;
        }
        resizeBound = true;
        $(window).on("resize", () => {
            for (const update of widescreenInstances) {
                update();
            }
        });
    };

    const resolveTarget = ($root, target) => {
        if (!target) {
            return null;
        }
        return typeof target === "string" ? $root.find(target) : $(target);
    };

    const rememberDimensions = ($element) => {
        $element.data({
            width: $element.width(),
            height: $element.height(),
        });
    };

    const recallDimensions = ($element) => {
        $element.width($element.data("width")).height($element.data("height"));
    };

    const setTrueHeight = ($element, aspectRatio) => {
        // 扣除按比例缩放的画面高度后，剩余部分为标题栏与播放器控制栏等固定非画面高度。
        const barHeight = $element.data("height") - $element.data("width") / aspectRatio;
        $element.height($element.width() / aspectRatio + barHeight);
    };

    const setMaxHeight = ($root, $container) => {
        const rootHeight = $root.outerHeight(true);
        let childrenHeight = 0;
        $root.children().each((_, child) => {
            childrenHeight += $(child).outerHeight(true);
        });
        $container.css("max-height", `calc(100% - ${parseInt(childrenHeight - rootHeight + 2 - (Number.EPSILON || EPSILON))}px)`);
    };

    const mount = (root, options = {}) => {
        const $root = $(root);
        const $container = resolveTarget($root, options.mount) || $root;
        const $toggleButton = resolveTarget($root, options.toggle);
        const widescreenOption = options.widescreen || null;
        const $widescreenButton = widescreenOption ? resolveTarget($root, widescreenOption.button) : null;
        const $titleBar = widescreenOption
            ? resolveTarget($root, widescreenOption.titleBar) || $widescreenButton?.parent() || null
            : null;
        const aspectRatio = widescreenOption?.aspectRatio ?? options.aspectRatio ?? DEFAULT_ASPECT_RATIO;
        const widescreenMinWidth = widescreenOption?.minWidth ?? DEFAULT_WIDESCREEN_MIN_WIDTH;
        const $maxWidthRoot = $(widescreenOption?.maxWidthRoot || "#mw-content-text");

        const iframe = document.createElement("iframe");
        iframe.className = options.iframeClass
            ? `iframe-player-iframe ${options.iframeClass}`
            : "iframe-player-iframe";
        iframe.allowFullscreen = options.allowFullscreen !== false;
        if (options.iframeAttrs) {
            for (const [name, value] of Object.entries(options.iframeAttrs)) {
                if (value !== undefined && value !== null) {
                    iframe.setAttribute(name, String(value));
                }
            }
        }
        if (options.width !== undefined) {
            iframe.style.width = options.width;
        }
        if (options.height !== undefined) {
            iframe.style.height = options.height;
        }
        if (options.maxWidth !== undefined) {
            iframe.style.maxWidth = options.maxWidth;
        }
        if (options.maxHeight !== undefined) {
            iframe.style.maxHeight = options.maxHeight;
        }

        if (options.sizeContainer) {
            if (options.width !== undefined) {
                $container.css("width", options.width);
            }
            if (options.height !== undefined) {
                $container.css("height", options.height);
            }
            if (options.maxWidth !== undefined) {
                $container.css("max-width", options.maxWidth);
            }
            if (options.maxHeight !== undefined) {
                $container.css("max-height", options.maxHeight);
            }
        }

        const overlay = document.createElement("div");
        overlay.className = options.overlayClass
            ? `iframe-player-loading ${options.overlayClass}`
            : "iframe-player-loading";
        overlay.textContent = options.loadingText ?? wgULS(
            "正在加载中，若长时间空白则说明是网络问题……",
            "正在載入中，若長時間空白則表示網路有問題……",
            null,
            null,
            "正在載入中，若長時間空白則表示網絡有問題……",
        );
        if (options.overlaySize) {
            if (options.width !== undefined && options.width !== "auto") {
                overlay.style.width = options.width;
            }
            if (options.height !== undefined && options.height !== "auto") {
                overlay.style.height = options.height;
            }
        }

        if (options.prepend) {
            $root.prepend(iframe);
        } else {
            $container.append(iframe);
        }
        $container.append(overlay);

        let currentSrc = options.src || "";
        let loadTriggered = false;
        let overlayVisible = true;
        let fallbackTimer = null;
        let isWidescreen = false;
        const preloadHandlers = [];

        const hideOverlay = () => {
            if (!overlayVisible) {
                return;
            }
            overlayVisible = false;
            if (fallbackTimer !== null) {
                clearTimeout(fallbackTimer);
                fallbackTimer = null;
            }
            $(overlay).fadeOut(OVERLAY_FADE_DURATION);
        };

        // 只有真正给 iframe 赋值 src 之后，load 事件才会隐藏加载层，避免 about:blank 误触发。
        iframe.addEventListener("load", () => {
            if (!loadTriggered) {
                return;
            }
            hideOverlay();
        });

        const triggerLoad = () => {
            if (loadTriggered || !currentSrc) {
                return;
            }
            loadTriggered = true;
            const finalSrc = typeof options.transformSrc === "function"
                ? options.transformSrc(currentSrc, iframe)
                : currentSrc;
            iframe.src = finalSrc;
            fallbackTimer = setTimeout(hideOverlay, FALLBACK_LOAD_TIMEOUT);
        };

        const applyWidescreenLayout = () => {
            const parentWidth = $root.parent().width() || 0;
            const contentWidth = $maxWidthRoot.length ? $maxWidthRoot.width() || 0 : parentWidth;
            $root.css("width", parentWidth > Math.min(widescreenMinWidth, contentWidth) ? "73%" : "100%");
            setTrueHeight($root, aspectRatio);
            setMaxHeight($root, $container);
        };

        const enterWidescreen = () => {
            if (!$widescreenButton?.length || isWidescreen || !$root.hasClass("onshow")) {
                return;
            }
            isWidescreen = true;
            $root.addClass("widescreen");
            $widescreenButton.text(widescreenOption.enterText ?? "退出宽屏");
            rememberDimensions($root);
            applyWidescreenLayout();
            rememberDimensions($(iframe));
            rememberDimensions($container);
            $(iframe).css({ width: "100%", height: "100%" });
            $container.css({ width: "100%", height: "100%" });
            if ($titleBar?.length) {
                $container.height($root.height() - $titleBar.height());
            }
            setMaxHeight($root, $container);
            widescreenInstances.add(applyWidescreenLayout);
            ensureResizeListener();
        };

        const exitWidescreen = () => {
            if (!$widescreenButton?.length || !isWidescreen) {
                return;
            }
            isWidescreen = false;
            widescreenInstances.delete(applyWidescreenLayout);
            $root.removeClass("widescreen");
            $widescreenButton.text(widescreenOption.exitText ?? "显示宽屏");
            recallDimensions($container);
            recallDimensions($(iframe));
            recallDimensions($root);
        };

        const expand = ({ auto = false } = {}) => {
            if ($root.hasClass("onshow")) {
                return;
            }
            if (!auto) {
                $root.width($container.outerWidth(true));
            }
            $root.addClass("onshow");
            $container.show();
            if ($toggleButton?.length) {
                $toggleButton.text("隐藏视频");
            }
            if (auto) {
                $root.removeAttr("style");
            }
            $(window).trigger("resize");
        };

        const collapse = () => {
            if (!$root.hasClass("onshow")) {
                return;
            }
            if (isWidescreen) {
                exitWidescreen();
            }
            $root.removeClass("onshow");
            $container.hide();
            if ($toggleButton?.length) {
                $toggleButton.text("显示视频");
            }
            $root.removeAttr("style");
        };

        const toggle = () => {
            if ($root.hasClass("onshow")) {
                collapse();
            } else {
                expand();
            }
        };

        if ($toggleButton?.length) {
            $toggleButton.on("click", toggle);
        }
        if ($widescreenButton?.length) {
            $widescreenButton.on("click", () => {
                if (!$root.hasClass("onshow")) {
                    return;
                }
                if (isWidescreen) {
                    exitWidescreen();
                } else {
                    enterWidescreen();
                }
            });
        }

        const preload = {
            add: (handler) => {
                if (typeof handler === "function" && !preloadHandlers.includes(handler)) {
                    preloadHandlers.push(handler);
                }
                return preload;
            },
            remove: (handler) => {
                const index = preloadHandlers.indexOf(handler);
                if (index !== -1) {
                    preloadHandlers.splice(index, 1);
                }
                return preload;
            },
        };

        const player = {
            iframe,
            overlay,
            container: $container[0],
            preload,
            get src() {
                return currentSrc;
            },
            set src(value) {
                // 仅在 iframe 尚未开始加载前改写地址，避免打断正在播放的视频。
                if (!loadTriggered) {
                    currentSrc = value || "";
                }
            },
            expand,
            collapse,
            toggle,
            enterWidescreen,
            exitWidescreen,
        };

        const start = async () => {
            const handlers = preloadHandlers.slice();
            for (const handler of handlers) {
                try {
                    await handler(player);
                } catch (error) {
                    console.warn("libIframePlayer preload handler failed:", error);
                }
            }
            if (options.autoExpand) {
                expand({ auto: true });
            }
            loadHandlers.set(iframe, triggerLoad);
            getObserver().observe(iframe);
        };

        // 延迟到当前微任务再运行 preload，保证调用方在 mount() 返回后同步注册的处理器都能生效。
        (async () => {
            await null;
            await start();
        })();

        return player;
    };

    window.iframePlayer = {
        validateLength,
        mount,
    };
})();
