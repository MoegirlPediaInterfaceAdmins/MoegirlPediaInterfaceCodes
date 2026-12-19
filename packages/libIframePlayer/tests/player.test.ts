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

const createEnvironment = (html: string, { mockLayout = false, withObserver = true, withEntryProperty = true } = {}) => {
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

    if (withObserver) {
        vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    } else {
        vi.stubGlobal("IntersectionObserver", undefined);
    }
    if (!withEntryProperty) {
        class EmptyEntry {
            readonly placeholder = true;
        }
        vi.stubGlobal("IntersectionObserverEntry", EmptyEntry);
    }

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
            const first = this[0];
            return heights.get(first) ?? getMockDimension(first, "mockHeight", 0);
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
                return heights.get(first) ?? (getNumericStyle(first, "height") || getMockDimension(first, "mockHeight", 0));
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

    return { api, latestObserver, observers };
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

    it("在缺少 IntersectionObserver 或 isIntersecting 特性时直接回退加载并启动遮罩超时", async () => {
        vi.useFakeTimers();
        for (const envOptions of [{ withObserver: false }, { withObserver: true, withEntryProperty: false }]) {
            const { api, observers } = createEnvironment("<div class=\"fallback\"></div>", envOptions);
            const root = requireElement(document.querySelector<HTMLElement>(".fallback"));
            const player = api.mount(root, {
                src: "https://example.test/fallback",
                transformSrc: (src) => `${src}?direct=1`,
            });
            await flushMicrotasks();

            expect(observers).toHaveLength(0);
            expect(player.iframe.src).toBe("https://example.test/fallback?direct=1");
            expect(getComputedStyle(player.overlay).display).not.toBe("none");
            vi.advanceTimersByTime(13070);
            expect(getComputedStyle(player.overlay).display).toBe("none");
        }
    });

    it("支持首次进入视口后再延迟赋值 src，以及 transformSrc 异常时隔离故障并允许后续重试", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="late"></div>
            <div class="broken"></div>
            <div class="healthy"></div>
            <div class="empty-transform"></div>
        `);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        // 1. 首次进视口时 src 为空，稍后赋值仍应触发加载
        const latePlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".late")), { src: "" });
        await flushMicrotasks();
        const obs = latestObserver();
        obs.trigger(latePlayer.iframe, true);
        expect(latePlayer.iframe.getAttribute("src")).toBeNull();

        latePlayer.src = "https://example.test/arrived-late";
        expect(latePlayer.iframe.src).toBe("https://example.test/arrived-late");

        // 2. transformSrc 抛错不阻断同批其他实例，且后续修正再赋值可恢复加载
        let shouldFail = true;
        const brokenPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".broken")), {
            src: "https://example.test/broken",
            transformSrc: (src) => {
                if (shouldFail) {
                    throw new Error("boom");
                }
                return `${src}?recovered=1`;
            },
        });
        const healthyPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".healthy")), {
            src: "https://example.test/healthy",
        });
        const emptyTransformPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".empty-transform")), {
            src: "https://example.test/empty",
            transformSrc: () => "",
        });
        await flushMicrotasks();
        const batchObserver = latestObserver();
        batchObserver.trigger(brokenPlayer.iframe, true);
        batchObserver.trigger(healthyPlayer.iframe, true);
        batchObserver.trigger(emptyTransformPlayer.iframe, true);

        expect(healthyPlayer.iframe.src).toBe("https://example.test/healthy");
        expect(brokenPlayer.iframe.getAttribute("src")).toBeNull();
        expect(getComputedStyle(brokenPlayer.overlay).display).toBe("none");
        expect(emptyTransformPlayer.iframe.getAttribute("src")).toBeNull();
        expect(getComputedStyle(emptyTransformPlayer.overlay).display).toBe("none");
        expect(warn).toHaveBeenCalledTimes(1);

        shouldFail = false;
        brokenPlayer.src = "https://example.test/broken-retry";
        expect(brokenPlayer.iframe.src).toBe("https://example.test/broken-retry?recovered=1");
    });

    it("延迟 iframeAttrs 中的 src 与 srcdoc 到加载流程，并在 preload 失败时恢复备用地址", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="attr-src"></div>
            <div class="attr-srcdoc"></div>
        `);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);

        const attrSrcPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".attr-src")), {
            iframeAttrs: { src: "https://example.test/from-attr", title: undefined },
        });
        const explicitSrcPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".attr-src")), {
            src: "https://example.test/explicit-src",
            iframeAttrs: { src: "https://example.test/ignored-attr" },
        });
        const attrSrcdocPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".attr-srcdoc")), {
            iframeAttrs: { srcdoc: "<p>hello</p>" },
        });
        attrSrcPlayer.preload.add((player) => {
            player.src = "https://example.test/bad-preload";
            throw new Error("preload failed");
        });
        attrSrcPlayer.preload.add(() => {
            // 上一步失败已恢复备用地址，这里保持不改写
        });
        attrSrcdocPlayer.preload.add(vi.fn());
        attrSrcdocPlayer.preload.remove(vi.fn());
        attrSrcdocPlayer.preload.remove(() => undefined);

        await vi.waitFor(() => {
            expect(latestObserver().observe).toHaveBeenCalledWith(attrSrcPlayer.iframe);
            expect(latestObserver().observe).toHaveBeenCalledWith(attrSrcdocPlayer.iframe);
        });
        expect(attrSrcPlayer.iframe.getAttribute("src")).toBeNull();
        expect(attrSrcdocPlayer.iframe.getAttribute("srcdoc")).toBeNull();

        const observer = latestObserver();
        observer.trigger(attrSrcPlayer.iframe, true);
        observer.trigger(explicitSrcPlayer.iframe, true);
        observer.trigger(attrSrcdocPlayer.iframe, true);

        expect(attrSrcPlayer.iframe.src).toBe("https://example.test/from-attr");
        expect(explicitSrcPlayer.iframe.src).toBe("https://example.test/explicit-src");
        expect(attrSrcdocPlayer.iframe.srcdoc).toBe("<p>hello</p>");
    });

    it("支持默认挂载与子容器挂载的折叠、prepend 顺序、定位包含块、按钮文案与百分比宽高，且拒绝多根元素", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="default-mount" style="margin: 4px">
                <span class="toggle">展开音频</span>
            </div>
            <div class="nested-host">
                <div class="subinfo">外链</div>
                <div class="nested-mount" style="position: relative">
            </div>
            <div class="percent-host" style="position: relative"></div>
            <div class="multi"></div>
            <div class="multi"></div>
        `);

        // 多根选择器应直接拒绝，防止克隆出无法加载的副本
        expect(() => api.mount(".multi")).toThrow("mount target must match a single element");
        expect(() => api.mount(requireElement(document.querySelector<HTMLElement>(".nested-host")), {
            mount: ".multi",
        })).toThrow("mount target must match a single element");

        // 默认挂载：创建内部 stage，折叠时隐藏 stage 而保留控制按钮可见与根节点原有样式
        const defaultRoot = requireElement(document.querySelector<HTMLElement>(".default-mount"));
        const toggleBtn = requireElement(defaultRoot.querySelector<HTMLElement>(".toggle"));
        const defaultPlayer = api.mount(defaultRoot, {
            src: "https://example.test/default",
            toggle: toggleBtn,
            showText: "展开音频",
            hideText: "收起音频",
        });
        await flushMicrotasks();

        expect(defaultPlayer.container).not.toBe(defaultRoot);
        expect(defaultPlayer.container.classList.contains("iframe-player-stage")).toBe(true);
        expect(defaultPlayer.iframe.parentElement).toBe(defaultPlayer.container);
        expect(defaultPlayer.overlay.parentElement).toBe(defaultPlayer.container);

        // 预加载期间用户手动切换状态后，autoExpand 不再覆盖用户选择
        const toggleAutoRoot = document.createElement("div");
        document.body.append(toggleAutoRoot);
        let resolvePreload: (() => void) | undefined;
        const userChoicePlayer = api.mount(toggleAutoRoot, {
            src: "https://example.test/user-choice",
            toggle: document.createElement("button"),
            autoExpand: true,
        });
        userChoicePlayer.preload.add(async () => {
            await new Promise<void>((resolve) => {
                resolvePreload = resolve;
            });
        });
        await flushMicrotasks();
        userChoicePlayer.toggle();
        userChoicePlayer.toggle();
        resolvePreload?.();
        await flushMicrotasks();
        expect(toggleAutoRoot.classList.contains("onshow")).toBe(false);

        // 默认挂载展开后再折叠：控制按钮仍在根节点内保持可见，根节点原有 margin 不丢失
        toggleBtn.click();
        expect(defaultRoot.classList.contains("onshow")).toBe(true);
        expect(toggleBtn.textContent).toBe("收起音频");
        toggleBtn.click();
        expect(defaultRoot.classList.contains("onshow")).toBe(false);
        expect(defaultPlayer.container.style.display).toBe("none");
        expect(defaultRoot.style.display).toBe("");
        expect(defaultRoot.style.margin).toBe("4px");
        expect(toggleBtn.textContent).toBe("展开音频");

        // 显式子容器 + prepend：iframe 与遮罩同属子容器，已定位容器不重复添加 anchor 类
        const nestedHost = requireElement(document.querySelector<HTMLElement>(".nested-host"));
        const nestedMount = requireElement(nestedHost.querySelector<HTMLElement>(".nested-mount"));
        const nestedPlayer = api.mount(nestedHost, {
            mount: nestedMount,
            src: "https://example.test/nested",
            prepend: true,
        });
        await flushMicrotasks();
        expect(nestedPlayer.iframe.parentElement).toBe(nestedMount);
        expect(nestedPlayer.overlay.parentElement).toBe(nestedMount);
        expect(nestedMount.firstElementChild).toBe(nestedPlayer.iframe);
        expect(nestedMount.lastElementChild).toBe(nestedPlayer.overlay);
        expect(nestedMount.classList.contains("iframe-player-overlay-anchor")).toBe(false);

        // 静态子容器挂载时补充 iframe-player-overlay-anchor 建立定位包含块
        const staticMount = document.createElement("div");
        nestedHost.append(staticMount);
        const staticPlayer = api.mount(nestedHost, {
            mount: staticMount,
            src: "https://example.test/static-mount",
        });
        await flushMicrotasks();
        expect(staticPlayer.container.classList.contains("iframe-player-overlay-anchor")).toBe(true);
        expect(staticPlayer.iframe.parentElement).toBe(staticMount);
        expect(staticPlayer.overlay.parentElement).toBe(staticMount);

        // 默认 stage 配合百分比或 calc() 宽度时，宽度由 stage 承载，iframe 与遮罩填满同一个盒子
        const percentHost = requireElement(document.querySelector<HTMLElement>(".percent-host"));
        const percentPlayer = api.mount(percentHost, {
            src: "https://example.test/percent",
            width: "80%",
            height: "50%",
        });
        await flushMicrotasks();
        expect(percentPlayer.container.classList.contains("iframe-player-stage")).toBe(true);
        expect(percentPlayer.container.style.width).toBe("80%");
        expect(percentPlayer.iframe.style.width).toBe("100%");
        expect(percentPlayer.iframe.style.height).toBe("50%");
        expect(latestObserver().observe).toHaveBeenCalledWith(percentPlayer.iframe);

        const calcPlayer = api.mount(percentHost, {
            src: "https://example.test/calc",
            width: "calc(100% - 20px)",
            height: "120px",
            maxWidth: "640px",
            overlaySize: true,
        });
        await flushMicrotasks();
        expect(calcPlayer.container.style.width).toBe("calc(100% - 20px)");
        expect(calcPlayer.container.style.maxWidth).toBe("640px");
        expect(calcPlayer.iframe.style.width).toBe("100%");
        expect(calcPlayer.iframe.style.maxWidth).toBe("");
        // 流式遮罩跟随 stage（inset: 0），再写原百分比会按 stage 宽度二次折算
        expect(calcPlayer.overlay.style.width).toBe("");
        expect(calcPlayer.overlay.style.height).toBe("120px");
    });

    it("默认 stage 带切换按钮时初始隐藏，与按钮文案保持一致", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="plain"><span class="toggle">显示视频</span></div>
            <div class="shown onshow"><span class="toggle">隐藏视频</span></div>
            <div class="always"></div>
        `);
        const plain = requireElement(document.querySelector<HTMLElement>(".plain"));
        const plainButton = requireElement(plain.querySelector<HTMLElement>(".toggle"));
        const player = api.mount(plain, { src: "https://example.test/plain", toggle: plainButton });
        await flushMicrotasks();

        // 刚挂载：按钮写着“显示视频”，stage 不能已经可见
        expect(player.container.style.display).toBe("none");
        expect(plain.classList.contains("onshow")).toBe(false);
        expect(plainButton.textContent).toBe("显示视频");
        player.collapse();
        expect(player.container.style.display).toBe("none");
        expect(plainButton.textContent).toBe("显示视频");

        // 按钮首击展开，再点普通折叠
        plainButton.click();
        expect(player.container.style.display).toBe("");
        expect(plain.classList.contains("onshow")).toBe(true);
        expect(plainButton.textContent).toBe("隐藏视频");
        // 默认 stage 的宽度依赖根节点，展开时不回写根宽度（隐藏时量到的百分比宽度无意义）
        expect(plain.style.width).toBe("");
        latestObserver().trigger(player.iframe, true);
        expect(player.iframe.src).toBe("https://example.test/plain");
        player.collapse();
        expect(player.container.style.display).toBe("none");
        expect(plain.style.display).toBe("");
        expect(plainButton.textContent).toBe("显示视频");

        // 根已带 onshow 时不隐藏
        const shown = requireElement(document.querySelector<HTMLElement>(".shown"));
        const shownPlayer = api.mount(shown, { src: "https://example.test/shown", toggle: ".toggle" });
        expect(shownPlayer.container.style.display).toBe("");

        // autoExpand 在 preload 结束后展开
        const auto = document.createElement("div");
        auto.innerHTML = "<span class=\"toggle\">显示视频</span>";
        document.body.append(auto);
        const autoPlayer = api.mount(auto, { src: "https://example.test/auto", toggle: ".toggle", autoExpand: true });
        expect(autoPlayer.container.style.display).toBe("none");
        await flushMicrotasks();
        expect(auto.classList.contains("onshow")).toBe(true);
        expect(autoPlayer.container.style.display).toBe("");

        // 无按钮的常显场景不受影响
        const alwaysPlayer = api.mount(requireElement(document.querySelector<HTMLElement>(".always")), { src: "https://example.test/always" });
        expect(alwaysPlayer.container.style.display).toBe("");
    });

    it("无切换按钮的默认 stage 初始即标记展开，直接 collapse 与首次 toggle 都能收起", async () => {
        const { api } = createEnvironment(`
            <div class="always"></div>
            <div class="explicit"><div class="stage"></div></div>
        `);

        const always = requireElement(document.querySelector<HTMLElement>(".always"));
        const alwaysPlayer = api.mount(always, { src: "https://example.test/always" });
        await flushMicrotasks();

        // 画面可见时状态就是展开，collapse 不应因缺少 onshow 提前返回
        expect(alwaysPlayer.container.style.display).toBe("");
        expect(always.classList.contains("onshow")).toBe(true);
        alwaysPlayer.collapse();
        expect(always.classList.contains("onshow")).toBe(false);
        expect(alwaysPlayer.container.style.display).toBe("none");
        alwaysPlayer.expand();
        expect(alwaysPlayer.container.style.display).toBe("");
        alwaysPlayer.toggle();
        expect(always.classList.contains("onshow")).toBe(false);
        expect(alwaysPlayer.container.style.display).toBe("none");

        // 另一个实例的首次 toggle 同样收起，而不是只补标记
        const first = requireElement(document.createElement("div"));
        document.body.append(first);
        const firstPlayer = api.mount(first, { src: "https://example.test/first-toggle" });
        firstPlayer.toggle();
        expect(first.classList.contains("onshow")).toBe(false);
        expect(firstPlayer.container.style.display).toBe("none");

        // 显式 mount 的显隐归调用方所有，不替调用方加 onshow
        const explicit = requireElement(document.querySelector<HTMLElement>(".explicit"));
        api.mount(explicit, { mount: ".stage", src: "https://example.test/explicit" });
        expect(explicit.classList.contains("onshow")).toBe(false);
    });

    it("默认控件文案按繁简变体转换，自定义文案原样使用", () => {
        // 模拟繁体变体：wgULS 取第二个参数
        vi.stubGlobal("wgULS", (hans: string, hant?: string) => hant ?? hans);
        const { api } = createEnvironment(`
            <div class="hant"><span class="toggle">顯示影片</span><span class="ws">顯示寬屏</span></div>
            <div class="custom"><span class="toggle">展开音频</span><span class="ws">宽屏</span></div>
        `);

        const hant = requireElement(document.querySelector<HTMLElement>(".hant"));
        const hantToggle = requireElement(hant.querySelector<HTMLElement>(".toggle"));
        const hantWide = requireElement(hant.querySelector<HTMLElement>(".ws"));
        const hantPlayer = api.mount(hant, {
            src: "https://example.test/hant",
            toggle: ".toggle",
            widescreen: { button: ".ws" },
        });
        hantToggle.click();
        expect(hantToggle.textContent).toBe("隱藏影片");
        hantWide.click();
        expect(hantWide.textContent).toBe("退出寬屏");
        hantWide.click();
        expect(hantWide.textContent).toBe("顯示寬屏");
        hantPlayer.collapse();
        expect(hantToggle.textContent).toBe("顯示影片");

        const custom = requireElement(document.querySelector<HTMLElement>(".custom"));
        const customToggle = requireElement(custom.querySelector<HTMLElement>(".toggle"));
        const customWide = requireElement(custom.querySelector<HTMLElement>(".ws"));
        api.mount(custom, {
            src: "https://example.test/custom",
            toggle: ".toggle",
            showText: "展开音频",
            hideText: "收起音频",
            widescreen: { button: ".ws", enterText: "进入宽屏", exitText: "宽屏" },
        });
        customToggle.click();
        expect(customToggle.textContent).toBe("收起音频");
        customWide.click();
        expect(customWide.textContent).toBe("进入宽屏");
        customWide.click();
        expect(customWide.textContent).toBe("宽屏");
    });

    it("宽屏按钮直接挂在根节点下时，不把根节点作为标题栏减去高度", () => {
        const { api } = createEnvironment(`
            <div id="mw-content-text" data-mock-width="1000">
                <div class="wrapper" data-mock-width="1000">
                    <div class="video" style="width: 665px" data-mock-width="665" data-mock-height="441"><span class="ws">显示宽屏</span></div>
                </div>
            </div>
        `, { mockLayout: true });

        const root = requireElement(document.querySelector<HTMLElement>(".video"));
        const button = requireElement(root.querySelector<HTMLElement>(".ws"));
        const player = api.mount(root, {
            src: "https://example.test/wide-root-button",
            widescreen: { button: ".ws" },
        });

        button.click();
        expect(root.classList.contains("widescreen")).toBe(true);
        expect(button.textContent).toBe("退出宽屏");
        // 根节点下没有独立的标题栏，stage 占满根节点的整个高度；原先会减去根节点自身的高度，结果为 0
        expect(player.container.style.height).toBe("100%");
        expect(Number.parseFloat(player.container.style.height)).toBeGreaterThan(0);
        expect(root.style.height).not.toBe("0px");
        expect(player.iframe.style.height).toBe("100%");

        button.click();
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(button.textContent).toBe("显示宽屏");
        expect(root.style.width).toBe("665px");
        expect(root.style.height).toBe("");
        expect(player.container.style.height).toBe("");
        expect(player.container.style.width).toBe("");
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
        expect(player.container.firstElementChild).toBe(player.iframe);
        expect(player.overlay.style.width).toBe("660px");
        expect(player.overlay.style.height).toBe("150px");
        expect(player.container.style.width).toBe("");

        latestObserver().trigger(player.iframe, true);
        expect(player.iframe.src).toBe("https://example.test/audio?scheme=dark");
    });

    it("支持手动切换展开与 preload 结束后的自动展开，且不破坏调用方内联样式", async () => {
        const { api, latestObserver } = createEnvironment(`
            <div class="manual" style="display:none; margin: 6px">
                <div class="title"><span class="toggle">显示视频</span></div>
                <div class="stage" style="display:none"></div>
            </div>
            <div class="auto" data-auto-expand="true" style="display:none; margin: 8px">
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
        expect(manual.style.margin).toBe("6px");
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
        expect(auto.style.margin).toBe("8px");
        expect(latestObserver().observe).toHaveBeenCalledWith(autoPlayer.iframe);
    });

    it("支持宽屏带标题栏 resize 重算容器高度，并在退出时精确恢复原百分比宽度与 max-height", () => {
        const { api } = createEnvironment(`
            <div id="mw-content-text" data-mock-width="1000">
                <div class="wrapper" data-mock-width="1000">
                    <div class="video" style="width: 80% !important; height: 441px" data-mock-width="665" data-mock-height="441">
                        <div class="title" data-mock-height="30"><span class="widescreen">显示宽屏</span></div>
                        <div class="stage" style="width: 651px; max-height: 500px" data-mock-width="651" data-mock-height="411"></div>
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

        // 展开后进入宽屏：非画面高度 = 441 - 665 * 9 / 16 = 67.1875，扣除标题栏 30px 后容器高 411px
        $(root).addClass("onshow");
        button.click();
        expect(root.classList.contains("widescreen")).toBe(true);
        expect(button.textContent).toBe("退出宽屏");
        expect(root.style.width).toBe("73%");
        expect(player.container.style.width).toBe("100%");
        expect(player.container.style.height).toBe("411px");
        expect(player.iframe.style.width).toBe("100%");
        expect(player.iframe.style.height).toBe("100%");
        expect(player.container.style.maxHeight).toBe("calc(100% - 1px)");

        // 改变布局宽度并触发 resize：根宽变为 100%（730px），根高 730 * 9/16 + 67.1875 = 478.0625，容器高同步扣减标题栏 30px 为 448.0625px
        root.dataset.mockWidth = "730";
        requireElement(document.querySelector<HTMLElement>(".wrapper")).dataset.mockWidth = "800";
        $(window).trigger("resize");
        expect(root.style.width).toBe("100%");
        expect(Number.parseFloat(root.style.height)).toBeCloseTo(730 * 9 / 16 + (441 - 665 * 9 / 16), 3);
        expect(Number.parseFloat(player.container.style.height)).toBeCloseTo(730 * 9 / 16 + (441 - 665 * 9 / 16) - 30, 3);
        expect(player.container.style.maxHeight).toBe("calc(100% - 1px)");

        // 退出宽屏：精确恢复进入前的内联 CSS（含 !important 优先级与原 max-height）
        button.click();
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(button.textContent).toBe("显示宽屏");
        expect(root.style.getPropertyValue("width")).toBe("80%");
        expect(root.style.getPropertyPriority("width")).toBe("important");
        expect(root.style.height).toBe("441px");
        expect(player.container.style.width).toBe("651px");
        expect(player.container.style.height).toBe("");
        expect(player.container.style.maxHeight).toBe("500px");
        expect(player.iframe.style.width).toBe("665px");
        expect(player.iframe.style.height).toBe("441px");

        // 再次进入宽屏后直接收起：先退出宽屏恢复内联样式，再收起仅恢复展开前保存的 width
        button.click();
        expect(root.classList.contains("widescreen")).toBe(true);
        player.collapse();
        expect(root.classList.contains("onshow")).toBe(false);
        expect(root.classList.contains("widescreen")).toBe(false);
        expect(root.style.getPropertyValue("width")).toBe("80%");
        expect(root.style.getPropertyPriority("width")).toBe("important");
        expect(player.container.style.maxHeight).toBe("500px");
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
        const playerDefaults = api.mount(edge, { autoExpand: true });
        expect(playerDefaults.iframe).toBeInstanceOf(HTMLIFrameElement);
        expect(playerDefaults.container).not.toBe(edge);
        expect(playerDefaults.container.parentElement).toBe(edge);
        await flushMicrotasks();
        expect(edge.classList.contains("onshow")).toBe(true);
        playerDefaults.collapse();
        expect(playerDefaults.container.style.display).toBe("none");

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

        // 显式传入根节点自身作为 mount 也会自动创建 stage
        const rootAsMount = api.mount(edge, { mount: edge, src: "https://example.test/root-mount" });
        expect(rootAsMount.container).not.toBe(edge);
        expect(rootAsMount.container.parentElement).toBe(edge);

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
