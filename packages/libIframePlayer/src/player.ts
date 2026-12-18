import type { LazyLoadController } from "./observer.ts";
import type {
    IframePlayerApi,
    IframePlayerInstance,
    IframePlayerMountOptions,
    IframePlayerPreload,
    TargetLike,
} from "./types.ts";
import { validateLength } from "./validateLength.ts";
import type { DimensionsStore, WidescreenRegistry } from "./widescreen.ts";
import {
    applyDimensions,
    readDimensions,
    setMaxHeight,
    setTrueHeight,
} from "./widescreen.ts";

// 沿用既有播放器微件的兜底超时，避免第三方 iframe 被网络拦截时加载层一直遮挡页面。
const FALLBACK_LOAD_TIMEOUT = 13070;
const OVERLAY_FADE_DURATION = 370;
const DEFAULT_ASPECT_RATIO = 16 / 9;
// 665px 除以 0.73 约等于 911px，容器宽于此值时宽屏取 73%，避免过宽挤出视口。
const DEFAULT_WIDESCREEN_MIN_WIDTH = 911;

const toJQuery = (target: TargetLike): JQuery =>
    typeof target === "string" ? $(target) : $(target);

const resolveTarget = ($root: JQuery, target: TargetLike): JQuery =>
    typeof target === "string" ? $root.find(target) : toJQuery(target);

const getContainerElement = ($container: JQuery): HTMLElement => {
    const element = $container.get(0);
    if (!element) {
        throw new Error("libIframePlayer: mount target does not exist");
    }
    return element;
};

export interface CreateIframePlayerOptions {
    lazyLoader: LazyLoadController;
    widescreenRegistry: WidescreenRegistry;
    dimensionsStore: DimensionsStore;
}

export const createIframePlayer = ({
    lazyLoader,
    widescreenRegistry,
    dimensionsStore,
}: CreateIframePlayerOptions): IframePlayerApi => {
    const mount = (root: TargetLike, options: IframePlayerMountOptions = {}): IframePlayerInstance => {
        const $root = toJQuery(root);
        const rootElement = getContainerElement($root);
        const $container = options.mount !== undefined ? resolveTarget($root, options.mount) : $root;
        const container = getContainerElement($container);
        const $toggleButton = options.toggle !== undefined ? resolveTarget($root, options.toggle) : null;
        const widescreenOption = options.widescreen ?? null;
        const $widescreenButton = widescreenOption ? resolveTarget($root, widescreenOption.button) : null;
        const $titleBar = widescreenOption
            ? widescreenOption.titleBar !== undefined
                ? resolveTarget($root, widescreenOption.titleBar)
                : $widescreenButton?.length ? $widescreenButton.parent() : null
            : null;
        const aspectRatio = widescreenOption?.aspectRatio ?? options.aspectRatio ?? DEFAULT_ASPECT_RATIO;
        const widescreenMinWidth = widescreenOption?.minWidth ?? DEFAULT_WIDESCREEN_MIN_WIDTH;
        const $maxWidthRoot = widescreenOption?.maxWidthRoot !== undefined
            ? toJQuery(widescreenOption.maxWidthRoot)
            : $("#mw-content-text");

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

        const $iframe = $(iframe);
        let currentSrc = options.src ?? "";
        let loadTriggered = false;
        let overlayVisible = true;
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
        let isWidescreen = false;
        const preloadHandlers: ((player: IframePlayerInstance) => unknown)[] = [];

        const hideOverlay = (): void => {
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

        const triggerLoad = (): void => {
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

        const applyWidescreenLayout = (): void => {
            const parentWidth = $root.parent().width() ?? 0;
            const contentWidth = $maxWidthRoot.length ? $maxWidthRoot.width() ?? 0 : parentWidth;
            $root.css("width", parentWidth > Math.min(widescreenMinWidth, contentWidth) ? "73%" : "100%");
            setTrueHeight($root, aspectRatio, savedRootDimensions ?? readDimensions($root));
            setMaxHeight($root, $container);
        };

        let savedRootDimensions: { width: number; height: number } | null = null;

        const enterWidescreen = (): void => {
            if (!widescreenOption || !$widescreenButton?.length || isWidescreen || !$root.hasClass("onshow")) {
                return;
            }
            isWidescreen = true;
            $root.addClass("widescreen");
            $widescreenButton.text(widescreenOption.enterText ?? "退出宽屏");
            savedRootDimensions = readDimensions($root);
            applyWidescreenLayout();
            dimensionsStore.remember(rootElement, savedRootDimensions);
            dimensionsStore.remember(iframe, readDimensions($iframe));
            dimensionsStore.remember(container, readDimensions($container));
            $iframe.css({ width: "100%", height: "100%" });
            $container.css({ width: "100%", height: "100%" });
            if ($titleBar?.length) {
                $container.height(($root.height() ?? 0) - ($titleBar.height() ?? 0));
            }
            setMaxHeight($root, $container);
            widescreenRegistry.register(applyWidescreenLayout);
        };

        const exitWidescreen = (): void => {
            if (!widescreenOption || !$widescreenButton?.length || !isWidescreen) {
                return;
            }
            isWidescreen = false;
            widescreenRegistry.unregister(applyWidescreenLayout);
            $root.removeClass("widescreen");
            $widescreenButton.text(widescreenOption.exitText ?? "显示宽屏");
            const restoredContainer = dimensionsStore.recall(container);
            const restoredIframe = dimensionsStore.recall(iframe);
            const restoredRoot = dimensionsStore.recall(rootElement);
            for (const [dimensions, $target] of [
                [restoredContainer, $container],
                [restoredIframe, $iframe],
                [restoredRoot, $root],
            ] as const) {
                if (dimensions) {
                    applyDimensions($target, dimensions);
                }
            }
        };

        const expand = ({ auto = false } = {}): void => {
            if ($root.hasClass("onshow")) {
                return;
            }
            if (!auto) {
                $root.width($container.outerWidth(true) ?? 0);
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

        const collapse = (): void => {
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

        const toggle = (): void => {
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

        const preload: IframePlayerPreload = {
            add: (handler) => {
                if (!preloadHandlers.includes(handler)) {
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

        const player: IframePlayerInstance = {
            iframe,
            overlay,
            container,
            preload,
            get src() {
                return currentSrc;
            },
            set src(value: string) {
                // 仅在 iframe 尚未开始加载前改写地址，避免打断正在播放的视频。
                if (!loadTriggered) {
                    currentSrc = value;
                }
            },
            expand,
            collapse,
            toggle,
            enterWidescreen,
            exitWidescreen,
        };

        const start = async (): Promise<void> => {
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
            lazyLoader.schedule(iframe, triggerLoad);
        };

        // 延迟到当前微任务再运行 preload，保证调用方在 mount() 返回后同步注册的处理器都能生效。
        void (async () => {
            await Promise.resolve();
            await start();
        })();

        return player;
    };

    return {
        validateLength,
        mount,
    };
};
