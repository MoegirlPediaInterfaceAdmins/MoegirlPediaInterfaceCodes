import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IframePlayerApi } from "#packages/libIframePlayer/src/types.ts";

// 通过动态说明符加载纯 JS 模块，避免 packages/tsconfig.json 报 TS7016。
const rolldownSpecifier = "#build/rolldown";
const jqueryFactorySpecifier = "jquery/factory";
const { buildGadget } = await import(rolldownSpecifier) as {
    buildGadget: (entry: string, options?: { css?: boolean }) => Promise<{ js: string; css: string }>;
};
const { jQueryFactory } = await import(jqueryFactorySpecifier) as {
    jQueryFactory: (window: Window) => typeof $;
};

const entryPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "src",
    "index.ts",
);
const { js: bundleJs, css: bundleCss } = await buildGadget(entryPath, { css: true });

const requireValue = <T>(value: T | null | undefined): T => {
    if (value === null || value === undefined) {
        throw new Error("Expected value to exist");
    }
    return value;
};

interface BundleContext {
    win: Window & typeof globalThis;
    $: typeof $;
    observers: { observe: ReturnType<typeof vi.fn>; unobserve: ReturnType<typeof vi.fn>; triggerAll: (isIntersecting: boolean) => void }[];
    api: IframePlayerApi;
    cleanup: () => void;
}

const openedContexts: BundleContext[] = [];
afterEach(() => {
    vi.useRealTimers();
    while (openedContexts.length > 0) {
        openedContexts.pop()?.cleanup();
    }
});

// 在独立同源 iframe 的 jsdom window 中执行 Rolldown 打包产物，隔离顶层词法作用域并完整模拟浏览器全局。
const openBundleContext = (html: string, { withObserver = true } = {}): BundleContext => {
    const host = document.createElement("iframe");
    document.body.append(host);
    const win = requireValue(host.contentWindow) as Window & typeof globalThis;
    const doc = requireValue(host.contentDocument);

    const style = doc.createElement("style");
    style.textContent = bundleCss;
    doc.head.append(style);
    doc.body.innerHTML = html;

    const jq = jQueryFactory(win);
    jq.fx.off = true;
    Reflect.set(win, "$", jq);
    Reflect.set(win, "jQuery", jq);
    Reflect.set(win, "wgULS", (hans: string) => hans);

    const observers: { observe: ReturnType<typeof vi.fn>; unobserve: ReturnType<typeof vi.fn>; triggerAll: (isIntersecting: boolean) => void }[] = [];
    if (withObserver) {
        class MockEntry {
            readonly placeholder = true;
        }
        Reflect.defineProperty(MockEntry.prototype, "isIntersecting", {
            value: false,
            configurable: true,
        });
        class MockObserver {
            readonly targets = new Set<Element>();
            private readonly listener: (entries: { target: Element; isIntersecting: boolean }[]) => void;
            constructor(listener: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
                this.listener = listener;
                observers.push(this);
            }
            readonly observe = vi.fn((target: Element) => {
                this.targets.add(target);
            });
            readonly unobserve = vi.fn((target: Element) => {
                this.targets.delete(target);
            });
            readonly disconnect = vi.fn(() => {
                this.targets.clear();
            });
            readonly triggerAll = (isIntersecting: boolean): void => {
                this.listener([...this.targets].map((target) => ({ target, isIntersecting })));
            };
        }
        Reflect.set(win, "IntersectionObserver", MockObserver);
        Reflect.set(win, "IntersectionObserverEntry", MockEntry);
    } else {
        Reflect.set(win, "IntersectionObserver", undefined);
        Reflect.set(win, "IntersectionObserverEntry", undefined);
    }

    const script = doc.createElement("script");
    script.textContent = bundleJs;
    doc.head.append(script);

    const api: unknown = Reflect.get(win, "iframePlayer");
    if (typeof api !== "object" || api === null || !Reflect.has(api, "mount")) {
        throw new Error("Expected window.iframePlayer to be mounted");
    }

    const ctx: BundleContext = {
        win,
        $: jq,
        observers,
        api: api as IframePlayerApi,
        cleanup: () => {
            host.remove();
        },
    };
    openedContexts.push(ctx);
    return ctx;
};

describe("libIframePlayer 构建产物回归", () => {
    it("打包产物挂载 window.iframePlayer，在无观察器、延迟赋址、单实例异常和默认折叠下均正常工作", async () => {
        const { win, api } = openBundleContext(`
            <div id="mw-content-text" style="width: 1000px">
                <div class="wrap" style="width: 1000px">
                    <div id="default-fold" style="margin: 5px">
                        <button class="toggle">显示视频</button>
                    </div>
                    <div id="late-a"></div>
                    <div id="broken-b"></div>
                    <div id="healthy-c"></div>
                </div>
            </div>
        `, { withObserver: false });
        const warn = vi.spyOn(win.console, "warn").mockImplementation(() => undefined);

        // 1. 默认折叠 + 原内联样式保留 + 控制按钮与播放器分离
        const foldRoot = requireValue(win.document.getElementById("default-fold"));
        const toggle = requireValue(foldRoot.querySelector<HTMLButtonElement>(".toggle"));
        const foldPlayer = api.mount(foldRoot, {
            src: "https://example.test/fold",
            toggle,
            width: "640px",
            height: "360px",
        });
        // 2. 无观察器下迟到地址与单实例异常隔离
        const latePlayer = api.mount(requireValue(win.document.getElementById("late-a")), { src: "" });
        let shouldThrow = true;
        const brokenPlayer = api.mount(requireValue(win.document.getElementById("broken-b")), {
            src: "https://example.test/broken",
            transformSrc: (src) => {
                if (shouldThrow) {
                    throw new Error("bad transform");
                }
                return `${src}?ok=1`;
            },
        });
        const healthyPlayer = api.mount(requireValue(win.document.getElementById("healthy-c")), {
            src: "https://example.test/healthy",
        });

        await Promise.resolve();
        await Promise.resolve();

        // 无观察器时：有 src 的立即加载；空 src 稍后赋值也立即加载；transformSrc 失败只隐藏自身遮罩
        expect(foldPlayer.iframe.src).toBe("https://example.test/fold");
        expect(healthyPlayer.iframe.src).toBe("https://example.test/healthy");
        expect(latePlayer.iframe.getAttribute("src")).toBeNull();
        expect(brokenPlayer.iframe.getAttribute("src")).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);

        latePlayer.src = "https://example.test/late-ready";
        expect(latePlayer.iframe.src).toBe("https://example.test/late-ready");
        shouldThrow = false;
        brokenPlayer.src = "https://example.test/broken";
        expect(brokenPlayer.iframe.src).toBe("https://example.test/broken?ok=1");

        // 默认挂载展开再折叠：stage 隐藏，toggle 仍在根内且非 display:none，根 margin 不变
        toggle.click();
        expect(foldRoot.classList.contains("onshow")).toBe(true);
        toggle.click();
        expect(foldPlayer.container.style.display).toBe("none");
        expect(foldRoot.style.display).toBe("");
        expect(foldRoot.style.margin).toBe("5px");
        warn.mockRestore();
    });

    it("打包产物在宽屏带标题栏 resize 后退出，精确恢复原百分比宽度与 max-height", async () => {
        const { win, $: jq, observers, api } = openBundleContext(`
            <div id="mw-content-text" style="width: 1200px">
                <div class="wrap" style="width: 1200px">
                    <div id="wide" style="width: 80%; height: 450px">
                        <div class="title" style="height: 32px; padding: 4px; border: 2px solid #000"><button class="ws">显示宽屏</button></div>
                        <div id="stage" style="width: 640px; height: 400px; max-height: 520px"></div>
                    </div>
                </div>
            </div>
        `);

        const root = requireValue(win.document.getElementById("wide"));
        const title = requireValue(root.querySelector<HTMLElement>(".title"));
        const wsButton = requireValue(root.querySelector<HTMLButtonElement>(".ws"));

        // 用固定像素模拟真实盒模型尺寸以验证带标题栏（含 padding + border）的 resize 与恢复
        const titleHeight = 44;
        let measuredRootWidth = 800;
        const heights = new WeakMap<HTMLElement, number>();
        const jqProto = jq.fn as unknown as Record<string, unknown>;
        jqProto.width = function width(this: JQuery, val?: number | string) {
            const el = this[0];
            if (val === undefined) {
                if (el === root) {
                    return measuredRootWidth;
                }
                return el === root.parentElement ? 1200 : 800;
            }
            return this.each((_, node) => {
                node.style.width = `${String(val)}px`;
            });
        };
        jqProto.height = function height(this: JQuery, val?: number | string) {
            const el = this[0];
            if (val === undefined) {
                if (el === title) {
                    return titleHeight - 12;
                }
                if (el === root) {
                    return heights.get(el) ?? Number.parseFloat(root.style.height);
                }
                return 0;
            }
            return this.each((_, node) => {
                node.style.height = `${String(val)}px`;
                heights.set(node, Number(val));
            });
        };
        jqProto.outerHeight = function outerHeight(this: JQuery) {
            const el = this[0];
            if (el === title) {
                return titleHeight;
            }
            return heights.get(el) ?? 0;
        };

        const player = api.mount(root, {
            mount: "#stage",
            src: "https://example.test/wide",
            width: "640px",
            height: "400px",
            aspectRatio: 16 / 9,
            widescreen: {
                button: wsButton,
                titleBar: title,
            },
        });
        await Promise.resolve();
        await Promise.resolve();
        observers[0].triggerAll(true);
        expect(player.iframe.src).toBe("https://example.test/wide");

        player.expand();
        wsButton.click();
        expect(root.classList.contains("widescreen")).toBe(true);
        expect(player.container.style.height).toBe("406px");

        // resize 后根节点高度与容器高度同步更新（扣除含 padding 与 border 的标题栏 outerHeight）
        measuredRootWidth = 960;
        jq(win).trigger("resize");
        const expectedRootHeight = 960 * 9 / 16 + (450 - 800 * 9 / 16);
        expect(Number.parseFloat(root.style.height)).toBeCloseTo(expectedRootHeight, 2);
        expect(Number.parseFloat(player.container.style.height)).toBeCloseTo(expectedRootHeight - titleHeight, 2);

        wsButton.click();
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(root.style.width).toBe("640px");
        expect(root.style.height).toBe("450px");
        player.collapse();
        expect(root.classList.contains("onshow")).toBe(false);
        expect(root.style.width).toBe("80%");
        expect(root.style.height).toBe("450px");
        expect(player.container.style.width).toBe("640px");
        expect(player.container.style.height).toBe("400px");
        expect(player.container.style.maxHeight).toBe("520px");
        expect(player.iframe.style.width).toBe("640px");
        expect(player.iframe.style.height).toBe("400px");
    });
});
