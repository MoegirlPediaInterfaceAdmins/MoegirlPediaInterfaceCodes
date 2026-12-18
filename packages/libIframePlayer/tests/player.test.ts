import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime } from "#packages/libIframePlayer/src/runtime.ts";

const flushMicrotasks = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
};

const requireElement = <T extends Element>(element: T | null): T => {
    if (element === null) {
        throw new Error("Expected element to exist");
    }
    return element;
};

afterEach(() => {
    vi.useRealTimers();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
});

const createEnvironment = (html: string, { mockLayout = false } = {}) => {
    document.body.innerHTML = html;
    const observers: MockIntersectionObserver[] = [];

    class MockIntersectionObserver implements IntersectionObserver {
        readonly root = null;
        readonly rootMargin = "0px";
        readonly scrollMargin = "0px";
        readonly thresholds = [0];
        readonly targets = new Set<Element>();

        private readonly listener: ConstructorParameters<typeof IntersectionObserver>[0];

        constructor(listener: ConstructorParameters<typeof IntersectionObserver>[0]) {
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

        readonly takeRecords = (): IntersectionObserverEntry[] => [];

        readonly trigger = (target: Element, isIntersecting: boolean): void => {
            this.listener([{
                boundingClientRect: new DOMRectReadOnly(0, 0, 0, 0),
                intersectionRatio: isIntersecting ? 1 : 0,
                intersectionRect: new DOMRectReadOnly(0, 0, 0, 0),
                isIntersecting,
                rootBounds: null,
                target,
                time: 0,
            }], this);
        };
    }

    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    const api = createRuntime();

    const getNumericStyle = (element: HTMLElement | undefined, property: "width" | "height"): number => {
        const raw = element?.style[property] ?? "";
        return raw.endsWith("px") ? Number.parseFloat(raw) : 0;
    };

    const getMockDimension = (element: HTMLElement | undefined, key: "mockWidth" | "mockHeight", fallback: number): number => {
        const raw = element?.dataset[key];
        return raw !== undefined && raw !== "" ? Number(raw) : fallback;
    };

    if (mockLayout) {
        const heights = new WeakMap<HTMLElement, number>();
        const proto = $.fn as unknown as Record<string, unknown>;
        proto.outerWidth = function outerWidth(this: JQuery): number {
            return getMockDimension(this[0], "mockWidth", 665);
        };
        proto.outerHeight = function outerHeight(this: JQuery): number {
            return getMockDimension(this[0], "mockHeight", 0);
        };
        proto.width = function width(this: JQuery, value?: number | string): number | JQuery {
            const first = this[0];
            if (value === undefined) {
                const styleWidth = getNumericStyle(first, "width");
                return styleWidth > 0 ? styleWidth : getMockDimension(first, "mockWidth", 0);
            }
            return this.each((_, element) => {
                element.style.width = `${String(value)}px`;
                element.dataset.mockWidth = String(value);
            });
        };
        proto.height = function height(this: JQuery, value?: number | string): number | JQuery {
            const first = this[0];
            if (value === undefined) {
                const styleHeight = getNumericStyle(first, "height");
                return styleHeight > 0 ? styleHeight : heights.get(first) ?? getMockDimension(first, "mockHeight", 0);
            }
            return this.each((_, element) => {
                element.style.height = `${String(value)}px`;
                heights.set(element, Number(value));
                element.dataset.mockHeight = String(value);
            });
        };
    }

    const latestObserver = (): MockIntersectionObserver => {
        const observer = observers.at(-1);
        if (!observer) {
            throw new Error("Expected an IntersectionObserver instance");
        }
        return observer;
    };

    return { api, latestObserver };
};

describe("iframePlayer.mount", () => {
    it("在进入视口前不加载 iframe，加载完成或超时后隐藏加载层", async () => {
        vi.useFakeTimers();
        const { api, latestObserver } = createEnvironment(`
            <div class="box">
                <div class="stage"></div>
            </div>
        `);
        const box = requireElement(document.querySelector<HTMLElement>(".box"));
        const stage = requireElement(document.querySelector<HTMLElement>(".stage"));

        const player = api.mount(box, {
            mount: ".stage",
            src: "https://example.test/embed/1",
            width: "665px",
            height: "441px",
            maxWidth: "100%",
            maxHeight: "100vh",
            sizeContainer: true,
            iframeClass: "demo-iframe",
            overlayClass: "demo-overlay",
            iframeAttrs: { allow: "fullscreen", title: "Demo" },
        });

        const { iframe, overlay } = player;
        expect(iframe.parentElement).toBe(stage);
        expect(overlay.parentElement).toBe(stage);
        expect(iframe.classList.contains("iframe-player-iframe")).toBe(true);
        expect(iframe.classList.contains("demo-iframe")).toBe(true);
        expect(overlay.classList.contains("iframe-player-loading")).toBe(true);
        expect(overlay.classList.contains("demo-overlay")).toBe(true);
        expect(iframe.getAttribute("allow")).toBe("fullscreen");
        expect(iframe.getAttribute("title")).toBe("Demo");
        expect(iframe.style.width).toBe("665px");
        expect(iframe.style.height).toBe("441px");
        expect(stage.style.width).toBe("665px");
        expect(stage.style.height).toBe("441px");
        expect(iframe.getAttribute("src")).toBeNull();
        expect(overlay.textContent).toContain("正在加载中");

        await flushMicrotasks();
        const observer = latestObserver();
        expect(observer.observe).toHaveBeenCalledWith(iframe);

        // 尚未开始加载时的 load 事件（例如空文档）不能提前隐藏加载层
        iframe.dispatchEvent(new Event("load"));
        expect(getComputedStyle(overlay).display).not.toBe("none");

        observer.trigger(iframe, false);
        expect(iframe.getAttribute("src")).toBeNull();

        observer.trigger(iframe, true);
        expect(iframe.src).toBe("https://example.test/embed/1");
        expect(observer.unobserve).toHaveBeenCalledWith(iframe);

        iframe.dispatchEvent(new Event("load"));
        expect(getComputedStyle(overlay).display).toBe("none");

        // 超时兜底隐藏加载层，超时后再触发 load 也不会报错
        const second = api.mount(box, {
            mount: ".stage",
            src: "https://example.test/embed/2",
        });
        await flushMicrotasks();
        latestObserver().trigger(second.iframe, true);
        expect(getComputedStyle(second.overlay).display).not.toBe("none");
        vi.advanceTimersByTime(13070);
        expect(getComputedStyle(second.overlay).display).toBe("none");
        second.iframe.dispatchEvent(new Event("load"));
    });

    it("支持在 preload 阶段改写播放地址、移除处理器，并在异常时继续执行和回退", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="a"></div>
            <div class="b"></div>
        `);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const order: string[] = [];

        const playerA = api.mount(requireElement(document.querySelector<HTMLElement>(".a")), {
            src: "https://example.test/fallback-a",
        });
        const removed = vi.fn();
        playerA.preload.add(removed);
        playerA.preload.remove(removed);
        playerA.preload.add(async (player) => {
            await Promise.resolve();
            order.push("a-first");
            player.src = "https://example.test/resolved-a";
        });

        const playerB = api.mount(requireElement(document.querySelector<HTMLElement>(".b")), {
            src: "https://example.test/fallback-b",
        });
        playerB.preload.add(() => {
            order.push("b-failing");
            return Promise.reject(new Error("network error"));
        });
        playerB.preload.add(() => {
            order.push("b-after-error");
            return undefined;
        });

        expect(latestObserver).toThrow();
        await vi.waitFor(() => {
            expect(order).toContain("b-after-error");
        });
        await vi.waitFor(() => {
            expect(order).toContain("a-first");
        });
        expect(removed).not.toHaveBeenCalled();
        expect(order.indexOf("b-failing")).toBeLessThan(order.indexOf("b-after-error"));
        expect(warn).toHaveBeenCalledTimes(1);

        latestObserver().trigger(playerA.iframe, true);
        latestObserver().trigger(playerB.iframe, true);
        expect(playerA.iframe.src).toBe("https://example.test/resolved-a");
        expect(playerB.iframe.src).toBe("https://example.test/fallback-b");
    });

    it("在即将加载前调用 transformSrc，支持按插入顺序 prepend 与设置加载层尺寸", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="audio"><div class="subinfo">info</div></div>
        `);
        const audio = requireElement(document.querySelector<HTMLElement>(".audio"));
        const player = api.mount(audio, {
            src: "https://example.test/audio",
            width: "660px",
            height: "150px",
            overlaySize: true,
            prepend: true,
            transformSrc: (src, iframe) => `${src}?scheme=${iframe.dataset.scheme ?? "light"}`,
        });
        player.iframe.dataset.scheme = "dark";

        await flushMicrotasks();
        expect(audio.firstElementChild).toBe(player.iframe);
        expect(player.overlay.style.width).toBe("660px");
        expect(player.overlay.style.height).toBe("150px");
        expect(audio.style.width).toBe("");

        latestObserver().trigger(player.iframe, true);
        expect(player.iframe.src).toBe("https://example.test/audio?scheme=dark");
    });

    it("支持手动切换展开与 preload 结束后的自动展开", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="manual" style="display:none">
                <div class="title"><span class="toggle">显示视频</span></div>
                <div class="stage" style="display:none"></div>
            </div>
            <div class="auto" data-auto-expand="true" style="display:none">
                <div class="title"><span class="toggle">显示视频</span></div>
                <div class="stage" style="display:none"></div>
            </div>
        `);

        const manual = requireElement(document.querySelector<HTMLElement>(".manual"));
        api.mount(manual, {
            mount: ".stage",
            src: "https://example.test/manual",
            toggle: ".toggle",
        });
        await flushMicrotasks();
        expect(manual.classList.contains("onshow")).toBe(false);
        expect(requireElement(manual.querySelector<HTMLElement>(".stage")).style.display).toBe("none");

        const toggle = requireElement(manual.querySelector<HTMLElement>(".toggle"));
        toggle.click();
        expect(manual.classList.contains("onshow")).toBe(true);
        expect(requireElement(manual.querySelector<HTMLElement>(".stage")).style.display).not.toBe("none");
        expect(toggle.textContent).toBe("隐藏视频");

        toggle.click();
        expect(manual.classList.contains("onshow")).toBe(false);
        expect(requireElement(manual.querySelector<HTMLElement>(".stage")).style.display).toBe("none");
        expect(toggle.textContent).toBe("显示视频");

        const auto = requireElement(document.querySelector<HTMLElement>(".auto"));
        let resolvePreload: (() => void) | undefined;
        const autoPlayer = api.mount(auto, {
            mount: ".stage",
            src: "https://example.test/auto",
            toggle: ".toggle",
            autoExpand: true,
        });
        autoPlayer.preload.add(async () => {
            await new Promise<void>((resolve) => {
                resolvePreload = resolve;
            });
        });
        await flushMicrotasks();
        expect(auto.classList.contains("onshow")).toBe(false);

        resolvePreload?.();
        await flushMicrotasks();
        expect(auto.classList.contains("onshow")).toBe(true);
        expect(requireElement(auto.querySelector<HTMLElement>(".stage")).style.display).not.toBe("none");
        expect(requireElement(auto.querySelector<HTMLElement>(".toggle")).textContent).toBe("隐藏视频");
        expect(auto.getAttribute("style")).toBeNull();
        expect(latestObserver().observe).toHaveBeenCalledWith(autoPlayer.iframe);
    });

    it("支持进入宽屏、退出宽屏与窗口 resize 时按比例重算尺寸", () => {
        const { api } = createEnvironment(`
            <div id="mw-content-text" data-mock-width="1000">
                <div class="wrapper" data-mock-width="1000">
                    <div class="video" data-mock-width="665" data-mock-height="441">
                        <div class="title" data-mock-height="30"><span class="widescreen">显示宽屏</span></div>
                        <div class="stage" data-mock-width="651" data-mock-height="411"></div>
                    </div>
                </div>
            </div>
        `, { mockLayout: true });

        const root = requireElement(document.querySelector<HTMLElement>(".video"));
        const button = requireElement(document.querySelector<HTMLElement>(".widescreen"));
        const player = api.mount(root, {
            mount: ".stage",
            src: "https://example.test/wide",
            width: "665px",
            height: "441px",
            aspectRatio: 16 / 9,
            toggle: ".toggle",
            widescreen: {
                button: ".widescreen",
                titleBar: ".title",
            },
        });

        // 未展开时点击宽屏或直接调用 enterWidescreen / exitWidescreen 均无效
        button.click();
        player.enterWidescreen();
        player.exitWidescreen();
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(player.src).toBe("https://example.test/wide");

        // 展开后进入宽屏：非画面高度 = 441 - 665 * 9 / 16 = 67.1875
        $(root).addClass("onshow");
        button.click();
        expect(root.classList.contains("widescreen")).toBe(true);
        expect(button.textContent).toBe("退出宽屏");
        expect(root.style.width).toBe("73%");
        expect(player.container.style.width).toBe("100%");
        expect(player.container.style.height).toBe("411px");
        expect(player.iframe.style.width).toBe("100%");
        expect(player.iframe.style.height).toBe("100%");
        // 2 - Number.EPSILON 经 parseInt 向下取整后为 1px
        expect(player.container.style.maxHeight).toBe("calc(100% - 1px)");

        // 改变布局宽度并触发 resize：父容器宽度 <= 911 时容器变为 100%，按比例重算根容器高度与 max-height
        root.dataset.mockWidth = "730";
        requireElement(document.querySelector<HTMLElement>(".wrapper")).dataset.mockWidth = "800";
        $(window).trigger("resize");
        expect(root.style.width).toBe("100%");
        expect(Number.parseFloat(root.style.height)).toBeCloseTo(730 * 9 / 16 + (441 - 665 * 9 / 16), 3);
        expect(player.container.style.maxHeight).toBe("calc(100% + 34px)");

        // 处于宽屏状态时收起，应自动退出宽屏并清除根容器内联样式
        player.collapse();
        expect(root.classList.contains("onshow")).toBe(false);
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(root.getAttribute("style")).toBeNull();

        // 再次展开并测试通过宽屏按钮退出宽屏，恢复原有尺寸
        player.expand();
        button.click();
        expect(root.classList.contains("widescreen")).toBe(true);
        button.click();
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(button.textContent).toBe("显示宽屏");
        expect(root.style.width).toBe("651px");
        expect(player.container.style.width).toBe("651px");
        expect(player.iframe.style.width).toBe("665px");
    });

    it("覆盖空挂载目标、auto 尺寸、加载后改址保护、重复状态切换与缺省宽屏选项", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="empty-root"></div>
            <div class="edge">
                <div class="bar"><span class="ws">宽屏</span></div>
                <div class="stage"></div>
            </div>
        `);

        // 挂载目标不存在时明确抛出错误
        expect(() => api.mount(requireElement(document.querySelector<HTMLElement>(".empty-root")), {
            mount: ".missing",
        })).toThrow("mount target does not exist");

        const edge = requireElement(document.querySelector<HTMLElement>(".edge"));
        const playerDefaults = api.mount(edge);
        expect(playerDefaults.iframe).toBeInstanceOf(HTMLIFrameElement);
        expect(playerDefaults.container).toBe(edge);

        const player = api.mount(edge, {
            mount: ".stage",
            src: "",
            allowFullscreen: false,
            loadingText: "自定义加载提示",
            width: "auto",
            height: "auto",
            maxWidth: "100%",
            maxHeight: "100vh",
            sizeContainer: true,
            overlaySize: true,
            toggle: ".missing-toggle",
            widescreen: {
                button: ".ws",
                titleBar: ".missing-title",
                maxWidthRoot: ".missing-root",
                enterText: "退出",
                exitText: "宽屏",
            },
        });

        expect(player.iframe.allowFullscreen).toBe(false);
        expect(player.overlay.textContent).toBe("自定义加载提示");
        expect(player.overlay.style.width).toBe("");
        expect(player.overlay.style.height).toBe("");
        expect(player.container.style.maxWidth).toBe("100%");
        expect(player.container.style.maxHeight).toBe("100vh");

        // 空 src 时不写入 iframe.src
        await flushMicrotasks();
        latestObserver().trigger(player.iframe, true);
        expect(player.iframe.getAttribute("src")).toBeNull();

        // 未展开或未配置宽屏按钮时直接调用 enterWidescreen / exitWidescreen，以及重复进入宽屏均为空操作
        player.enterWidescreen();
        player.exitWidescreen();
        $(edge).addClass("onshow");
        player.enterWidescreen();
        player.enterWidescreen();
        player.exitWidescreen();
        expect(player.src).toBe("");

        // preload 重复注册与重复移除、重复 expand / collapse / toggle
        const handler = vi.fn();
        player.preload.add(handler);
        player.preload.add(handler);
        player.preload.remove(handler);
        player.preload.remove(handler);
        player.preload.remove(vi.fn());

        const playerWithPreload = api.mount(edge, {
            mount: ".stage",
            src: "https://example.test/preload-dup",
        });
        playerWithPreload.preload.add(handler);
        playerWithPreload.preload.add(handler);
        await flushMicrotasks();
        expect(handler).toHaveBeenCalledTimes(1);

        player.expand();
        player.expand();
        player.collapse();
        player.collapse();
        player.toggle();
        player.toggle();

        // 已开始加载后改写 player.src 不覆盖 iframe.src
        const stage = requireElement(edge.querySelector<HTMLElement>(".stage"));
        const player2 = api.mount(edge, {
            mount: stage,
            src: "https://example.test/initial",
            toggle: document.createElement("button"),
        });
        await flushMicrotasks();
        latestObserver().trigger(player2.iframe, true);
        player2.src = "https://example.test/after-load";
        expect(player2.iframe.src).toBe("https://example.test/initial");
    });
});
