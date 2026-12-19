import type { LazyLoadController } from "./observer.ts";
import type {
    IframePlayerApi,
    IframePlayerInstance,
    IframePlayerMountOptions,
    IframePlayerPreload,
    TargetLike,
} from "./types.ts";
import { validateLength } from "./validateLength.ts";
import type { ElementDimensions, RestoreInlineStyles, WidescreenRegistry } from "./widescreen.ts";
import {
    readDimensions,
    saveInlineStyles,
    setMaxHeight,
    setTrueHeight,
} from "./widescreen.ts";

// 沿用既有播放器微件的兜底超时，避免第三方 iframe 被网络拦截时加载层一直遮挡页面。
const FALLBACK_LOAD_TIMEOUT = 13070;
const OVERLAY_FADE_DURATION = 370;
const DEFAULT_ASPECT_RATIO = 16 / 9;
// 665px 除以 0.73 约等于 911px，容器宽于此值时宽屏取 73%，避免过宽挤出视口。
const DEFAULT_WIDESCREEN_MIN_WIDTH = 911;
const POSITIONED_VALUES = new Set(["relative", "absolute", "fixed", "sticky"]);

const toJQuery = (target: TargetLike): JQuery =>
    typeof target === "string" ? $(target) : $(target);

const resolveTarget = ($root: JQuery, target: TargetLike): JQuery =>
    typeof target === "string" ? $root.find(target) : toJQuery(target);

const getSingleElement = ($target: JQuery, label: string): HTMLElement => {
    if ($target.length > 1) {
        throw new Error(`libIframePlayer: ${label} must match a single element`);
    }
    const element = $target.get(0);
    if (!element) {
        throw new Error(`libIframePlayer: ${label} does not exist`);
    }
    return element;
};

export interface CreateIframePlayerOptions {
    lazyLoader: LazyLoadController;
    widescreenRegistry: WidescreenRegistry;
}

export const createIframePlayer = ({
    lazyLoader,
    widescreenRegistry,
}: CreateIframePlayerOptions): IframePlayerApi => {
    const mount = (root: TargetLike, options: IframePlayerMountOptions = {}): IframePlayerInstance => {
        const $root = toJQuery(root);
        const rootElement = getSingleElement($root, "mount target");
        const $requestedMount = options.mount !== undefined ? resolveTarget($root, options.mount) : $root;
        const requestedMountElement = getSingleElement($requestedMount, "mount target");
        const usesDefaultStage = requestedMountElement === rootElement;

        // 省略 mount 或显式传入根节点时创建内部 stage，把可折叠播放器内容与根内控制按钮、调用方样式分离。
        let container = requestedMountElement;
        if (usesDefaultStage) {
            const stage = document.createElement("div");
            stage.className = "iframe-player-stage";
            if (options.prepend) {
                rootElement.prepend(stage);
            } else {
                rootElement.append(stage);
            }
            container = stage;
        }
        const $container = $(container);
        if (!usesDefaultStage) {
            const containerPosition = $container.css("position");
            if (!POSITIONED_VALUES.has(containerPosition)) {
                container.classList.add("iframe-player-overlay-anchor");
            }
        }

        // 百分比或含父级相对函数的宽度若写在 fit-content 容器内的 iframe 上，会按 iframe 固有宽度塌缩；
        // 交由默认 stage 承载后，iframe 与遮罩（inset: 0）填满同一个盒子，遮罩不会越过画面。
        const fluidStage = usesDefaultStage && !options.sizeContainer
            && options.width !== undefined && /[%()]/.test(options.width);

        const $toggleButton = options.toggle !== undefined ? resolveTarget($root, options.toggle) : null;
        const widescreenOption = options.widescreen ?? null;
        const $widescreenButton = widescreenOption ? resolveTarget($root, widescreenOption.button) : null;
        const $titleBar = widescreenOption
            ? widescreenOption.titleBar !== undefined
                ? resolveTarget($root, widescreenOption.titleBar)
                // 按钮直接挂在根节点下时，父级就是根节点自身；把它作为标题栏会把根节点的整个高度减去。只有独立的标题栏才减去高度。
                : $widescreenButton?.length ? $widescreenButton.parent().not(rootElement) : null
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

        let currentSrc = options.src ?? "";
        let deferredSrcdoc: string | null = null;
        if (options.iframeAttrs) {
            for (const [name, value] of Object.entries(options.iframeAttrs)) {
                if (value === undefined || value === null) {
                    continue;
                }
                const lowerName = name.toLowerCase();
                const stringValue = String(value);
                // 延迟 src/srcdoc 到真正加载时再写入，防止绕过 preload 与视口观察提前触发加载。
                if (lowerName === "srcdoc") {
                    deferredSrcdoc = stringValue;
                    continue;
                }
                if (lowerName === "src") {
                    if (currentSrc === "") {
                        currentSrc = stringValue;
                    }
                    continue;
                }
                iframe.setAttribute(name, stringValue);
            }
        }

        if (fluidStage) {
            container.style.width = options.width ?? "";
            container.style.maxWidth = options.maxWidth ?? "100%";
            iframe.style.width = "100%";
        } else {
            if (options.width !== undefined) {
                iframe.style.width = options.width;
            }
            if (options.maxWidth !== undefined) {
                iframe.style.maxWidth = options.maxWidth;
            }
        }
        if (options.height !== undefined) {
            iframe.style.height = options.height;
        }
        if (options.maxHeight !== undefined) {
            iframe.style.maxHeight = options.maxHeight;
        }

        if (options.sizeContainer) {
            if (options.width !== undefined) {
                container.style.width = options.width;
            }
            if (options.height !== undefined) {
                container.style.height = options.height;
            }
            if (options.maxWidth !== undefined) {
                container.style.maxWidth = options.maxWidth;
            }
            if (options.maxHeight !== undefined) {
                container.style.maxHeight = options.maxHeight;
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
            // 流式遮罩跟随 stage（inset: 0），再写原宽度会按 stage 的宽度二次折算。
            if (!fluidStage && options.width !== undefined && options.width !== "auto") {
                overlay.style.width = options.width;
            }
            if (options.height !== undefined && options.height !== "auto") {
                overlay.style.height = options.height;
            }
        }

        // 使用原生 DOM 插入，确保 iframe 与遮罩始终同属唯一容器且不会被 jQuery 克隆到多个节点。
        if (options.prepend) {
            container.prepend(iframe, overlay);
        } else {
            container.append(iframe, overlay);
        }

        const $iframe = $(iframe);
        // 默认文案经过繁简转换（脚本写入的文字不经过站内的 LanguageConverter），调用方显式传入的文案保持原样。
        const showText = options.showText ?? wgULS("显示视频", "顯示影片");
        const hideText = options.hideText ?? wgULS("隐藏视频", "隱藏影片");
        const srcState = { current: currentSrc };
        let readyToLoad = false;
        let loadTriggered = false;
        let overlayVisible = true;
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
        let isWidescreen = false;
        let userToggled = false;
        let restoreExpandedRootWidth: RestoreInlineStyles | null = null;
        let restoreWidescreenStyles: RestoreInlineStyles | null = null;
        let savedRootDimensions: ElementDimensions | null = null;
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

        // 只有真正给 iframe 赋值 src 或 srcdoc 之后，load 事件才会隐藏加载层，避免 about:blank 误触发。
        iframe.addEventListener("load", () => {
            if (!loadTriggered) {
                return;
            }
            hideOverlay();
        });

        const tryLoad = (): void => {
            if (!readyToLoad || loadTriggered || srcState.current === "" && deferredSrcdoc === null) {
                return;
            }
            try {
                if (srcState.current !== "") {
                    const nextSrc = typeof options.transformSrc === "function"
                        ? options.transformSrc(srcState.current, iframe)
                        : srcState.current;
                    if (!nextSrc) {
                        hideOverlay();
                        return;
                    }
                    iframe.src = nextSrc;
                }
                if (deferredSrcdoc !== null) {
                    iframe.srcdoc = deferredSrcdoc;
                }
                loadTriggered = true;
                fallbackTimer = setTimeout(hideOverlay, FALLBACK_LOAD_TIMEOUT);
            } catch (error) {
                hideOverlay();
                console.warn("libIframePlayer could not load an iframe:", error);
            }
        };

        const applyWidescreenLayout = (): void => {
            const parentWidth = $root.parent().width() ?? 0;
            const contentWidth = $maxWidthRoot.length ? $maxWidthRoot.width() ?? 0 : parentWidth;
            $root.css("width", parentWidth > Math.min(widescreenMinWidth, contentWidth) ? "73%" : "100%");
            setTrueHeight($root, aspectRatio, savedRootDimensions ?? readDimensions($root));
            if ($titleBar?.length) {
                $container.height(Math.max(0, ($root.height() ?? 0) - ($titleBar.outerHeight(true) ?? 0)));
            }
            setMaxHeight($root, $container);
        };

        const enterWidescreen = (): void => {
            if (!widescreenOption || !$widescreenButton?.length || isWidescreen || !$root.hasClass("onshow")) {
                return;
            }
            isWidescreen = true;
            savedRootDimensions = readDimensions($root);
            // 在修改任何尺寸属性之前保存原内联声明（含 !important 优先级），退出宽屏时精确还原。
            const restoreRoot = saveInlineStyles(rootElement, ["width", "height"]);
            const restoreContainer = saveInlineStyles(container, ["width", "height", "max-height"]);
            const restoreIframe = saveInlineStyles(iframe, ["width", "height"]);
            restoreWidescreenStyles = () => {
                restoreRoot();
                restoreContainer();
                restoreIframe();
            };
            $root.addClass("widescreen");
            $widescreenButton.text(widescreenOption.enterText ?? wgULS("退出宽屏", "退出寬屏"));
            $iframe.css({ width: "100%", height: "100%" });
            $container.css({ width: "100%", height: "100%" });
            applyWidescreenLayout();
            widescreenRegistry.register(rootElement, applyWidescreenLayout);
        };

        const exitWidescreen = (): void => {
            if (!widescreenOption || !$widescreenButton?.length || !isWidescreen) {
                return;
            }
            isWidescreen = false;
            widescreenRegistry.unregister(applyWidescreenLayout);
            $root.removeClass("widescreen");
            $widescreenButton.text(widescreenOption.exitText ?? wgULS("显示宽屏", "顯示寬屏"));
            restoreWidescreenStyles?.();
            restoreWidescreenStyles = null;
        };

        const expand = ({ auto = false } = {}): void => {
            if (!auto) {
                userToggled = true;
            }
            if ($root.hasClass("onshow")) {
                return;
            }
            if (!auto && !usesDefaultStage) {
                // 手动展开前保存根节点原内联 width，收起时仅恢复这一项，不动调用方其他样式。
                // 默认 stage 的宽度本就依赖根节点（且此刻仍隐藏，测量到的百分比没有意义），不改写根宽度。
                restoreExpandedRootWidth = saveInlineStyles(rootElement, ["width"]);
                $root.width($container.outerWidth(true) ?? 0);
            }
            $root.addClass("onshow");
            $container.show();
            if ($toggleButton?.length) {
                $toggleButton.text(hideText);
            }
            $(window).trigger("resize");
        };

        const collapse = (): void => {
            userToggled = true;
            if (!$root.hasClass("onshow")) {
                return;
            }
            if (isWidescreen) {
                exitWidescreen();
            }
            $root.removeClass("onshow");
            $container.hide();
            if ($toggleButton?.length) {
                $toggleButton.text(showText);
            }
            if (restoreExpandedRootWidth !== null) {
                restoreExpandedRootWidth();
                restoreExpandedRootWidth = null;
            }
        };

        const toggle = (): void => {
            userToggled = true;
            if ($root.hasClass("onshow")) {
                collapse();
            } else {
                expand();
            }
        };

        if ($toggleButton?.length) {
            $toggleButton.on("click", toggle);
            // 默认 stage 的显隐只由本库维护：带切换按钮而根尚未 onshow 时初始即隐藏，避免画面可见而按钮写着“显示”。
            if (usesDefaultStage && !$root.hasClass("onshow")) {
                $container.hide();
            }
        } else if (usesDefaultStage && !$root.hasClass("onshow")) {
            // 没有切换按钮时 stage 初始就可见，状态同步为展开。否则 collapse() 会提前返回，首次 toggle() 只添加标记而不改变画面，
            // enterWidescreen 也会因为缺少 onshow 而不起作用。显式 mount 的显隐由调用方管理，这里不添加标记。
            $root.addClass("onshow");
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
                return srcState.current;
            },
            set src(value: string) {
                // 仅在 iframe 尚未开始加载前改写地址，避免打断正在播放的视频。
                if (!loadTriggered) {
                    srcState.current = value;
                    tryLoad();
                }
            },
            expand,
            collapse,
            toggle,
            enterWidescreen,
            exitWidescreen,
        };

        const runPreloadHandler = async (handler: (player: IframePlayerInstance) => unknown): Promise<void> => {
            const previousSrc = srcState.current;
            try {
                await handler(player);
            } catch (error) {
                // 处理器失败时回滚其对 src 的修改，确保仍按原备用地址加载。
                Reflect.set(srcState, "current", previousSrc);
                console.warn("libIframePlayer preload handler failed:", error);
            }
        };

        const start = async (): Promise<void> => {
            const handlers = preloadHandlers.slice();
            for (const handler of handlers) {
                await runPreloadHandler(handler);
            }
            if (options.autoExpand && !userToggled) {
                expand({ auto: true });
            }
            lazyLoader.schedule(iframe, () => {
                readyToLoad = true;
                tryLoad();
            });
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
