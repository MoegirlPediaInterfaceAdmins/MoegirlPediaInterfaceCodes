import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/libIframePlayer/Gadget-libIframePlayer.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    vi.useRealTimers();
    currentWindow?.close();
    currentWindow = undefined;
});

const createEnvironment = (html, { mockLayout = false } = {}) => {
    const { window } = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: "https://zh.moegirl.org.cn/",
        runScripts: "outside-only",
    });
    currentWindow = window;
    const $ = jQueryFactory(window);
    $.fx.off = true;
    const observers = [];

    class MockIntersectionObserver {
        constructor(listener) {
            this.listener = listener;
            this.targets = new Set();
            observers.push(this);
        }

        observe = vi.fn((target) => {
            this.targets.add(target);
        });

        unobserve = vi.fn((target) => {
            this.targets.delete(target);
        });

        trigger(target, isIntersecting) {
            this.listener([{ target, isIntersecting }]);
        }
    }

    Object.assign(window, {
        $,
        IntersectionObserver: MockIntersectionObserver,
        wgULS: (hans) => hans,
    });

    if (mockLayout) {
        const heights = new WeakMap();
        $.fn.outerWidth = function outerWidth() {
            return Number(this[0]?.dataset.mockWidth || 665);
        };
        $.fn.outerHeight = function outerHeight() {
            return Number(this[0]?.dataset.mockHeight || 0);
        };
        $.fn.width = function width(value) {
            if (value === undefined) {
                if (this[0]?.style.width.endsWith("px")) {
                    return Number.parseFloat(this[0].style.width);
                }
                return Number(this[0]?.dataset.mockWidth || 0);
            }
            this.each((_, element) => {
                element.style.width = `${value}px`;
                element.dataset.mockWidth = String(value);
            });
            return this;
        };
        $.fn.height = function height(value) {
            if (value === undefined) {
                if (this[0]?.style.height.endsWith("px")) {
                    return Number.parseFloat(this[0].style.height);
                }
                return heights.get(this[0]) ?? Number(this[0]?.dataset.mockHeight || 0);
            }
            this.each((_, element) => {
                element.style.height = `${value}px`;
                heights.set(element, Number(value));
                element.dataset.mockHeight = String(value);
            });
            return this;
        };
    }

    window.eval(source);
    const latestObserver = () => observers.at(-1);
    return { window, $, latestObserver };
};

const flushMicrotasks = async () => {
    await Promise.resolve();
    await Promise.resolve();
};

it("校验 CSS 长度并在非法值时回退到默认值", () => {
    const { window } = createEnvironment("");
    const { validateLength } = window.iframePlayer;

    expect(validateLength(undefined, "441px")).toEqual({ valid: false, value: "441px" });
    expect(validateLength("", "441px")).toEqual({ valid: false, value: "441px" });
    expect(validateLength(480, "441px")).toEqual({ valid: false, value: "441px" });
    expect(validateLength("0px", "441px")).toEqual({ valid: false, value: "441px" });
    expect(validateLength("-10px", "441px")).toEqual({ valid: false, value: "441px" });
    expect(validateLength("100foo", "441px")).toEqual({ valid: false, value: "441px" });
    expect(validateLength("abc", undefined)).toEqual({ valid: false, value: undefined });

    expect(validateLength("665", "441px")).toEqual({ valid: true, value: "665px" });
    expect(validateLength("66.5", "441px")).toEqual({ valid: true, value: "66.5px" });
    expect(validateLength("100%", "100%")).toEqual({ valid: true, value: "100%" });
    expect(validateLength("50.5vw", "100%")).toEqual({ valid: true, value: "50.5vw" });
    expect(validateLength("10rem", "441px")).toEqual({ valid: true, value: "10rem" });
    expect(validateLength("2Q", "441px")).toEqual({ valid: true, value: "2Q" });
});

it("在进入视口前不加载 iframe，加载完成或超时后隐藏加载层", async () => {
    vi.useFakeTimers();
    const { window, latestObserver } = createEnvironment(`
        <div class="box">
            <div class="stage"></div>
        </div>
    `);
    const box = window.document.querySelector(".box");
    const stage = window.document.querySelector(".stage");

    const player = window.iframePlayer.mount(box, {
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

    const iframe = player.iframe;
    const overlay = player.overlay;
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
    iframe.dispatchEvent(new window.Event("load"));
    expect(window.getComputedStyle(overlay).display).not.toBe("none");

    observer.trigger(iframe, false);
    expect(iframe.getAttribute("src")).toBeNull();

    observer.trigger(iframe, true);
    expect(iframe.src).toBe("https://example.test/embed/1");
    expect(observer.unobserve).toHaveBeenCalledWith(iframe);

    iframe.dispatchEvent(new window.Event("load"));
    expect(window.getComputedStyle(overlay).display).toBe("none");

    // 超时兜定隐藏加载层
    const second = window.iframePlayer.mount(box, {
        mount: ".stage",
        src: "https://example.test/embed/2",
    });
    await flushMicrotasks();
    latestObserver().trigger(second.iframe, true);
    expect(window.getComputedStyle(second.overlay).display).not.toBe("none");
    vi.advanceTimersByTime(13070);
    expect(window.getComputedStyle(second.overlay).display).toBe("none");
});

it("支持在 preload 阶段改写播放地址、移除处理器，并在异常时继续执行和回退", async () => {
    const { window, latestObserver } = createEnvironment(`
        <div class="a"></div>
        <div class="b"></div>
    `);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const order = [];

    const playerA = window.iframePlayer.mount(window.document.querySelector(".a"), {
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

    const playerB = window.iframePlayer.mount(window.document.querySelector(".b"), {
        src: "https://example.test/fallback-b",
    });
    playerB.preload.add(() => {
        order.push("b-failing");
        return Promise.reject(new Error("network error"));
    });
    playerB.preload.add(() => {
        order.push("b-after-error");
    });

    // 微任务尚未执行前还未开始观察
    expect(latestObserver()).toBeUndefined();
    await vi.waitFor(() => expect(order).toContain("b-after-error"));
    await vi.waitFor(() => expect(order).toContain("a-first"));
    expect(removed).not.toHaveBeenCalled();
    // 同一播放器的多个处理器按注册顺序执行，前一个抛出异常不影响后续处理器
    expect(order.indexOf("b-failing")).toBeLessThan(order.indexOf("b-after-error"));
    expect(warn).toHaveBeenCalledTimes(1);

    latestObserver().trigger(playerA.iframe, true);
    latestObserver().trigger(playerB.iframe, true);
    expect(playerA.iframe.src).toBe("https://example.test/resolved-a");
    expect(playerB.iframe.src).toBe("https://example.test/fallback-b");
});

it("在即将加载前调用 transformSrc，支持按插入顺序 prepend 与设置加载层尺寸", async () => {
    const { window, latestObserver } = createEnvironment(`
        <div class="audio"><div class="subinfo">info</div></div>
    `);
    const audio = window.document.querySelector(".audio");
    const player = window.iframePlayer.mount(audio, {
        src: "https://example.test/audio",
        width: "660px",
        height: "150px",
        overlaySize: true,
        prepend: true,
        transformSrc: (src, iframe) => `${src}?scheme=${iframe.dataset.scheme || "light"}`,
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
    const { window, latestObserver } = createEnvironment(`
        <div class="manual" style="display:none">
            <div class="title"><span class="toggle">显示视频</span></div>
            <div class="stage" style="display:none"></div>
        </div>
        <div class="auto" data-auto-expand="true" style="display:none">
            <div class="title"><span class="toggle">显示视频</span></div>
            <div class="stage" style="display:none"></div>
        </div>
    `);

    const manual = window.document.querySelector(".manual");
    window.iframePlayer.mount(manual, {
        mount: ".stage",
        src: "https://example.test/manual",
        toggle: ".toggle",
    });
    await flushMicrotasks();
    expect(manual.classList.contains("onshow")).toBe(false);
    expect(manual.querySelector(".stage").style.display).toBe("none");

    const toggle = manual.querySelector(".toggle");
    toggle.click();
    expect(manual.classList.contains("onshow")).toBe(true);
    expect(manual.querySelector(".stage").style.display).not.toBe("none");
    expect(toggle.textContent).toBe("隐藏视频");

    toggle.click();
    expect(manual.classList.contains("onshow")).toBe(false);
    expect(manual.querySelector(".stage").style.display).toBe("none");
    expect(toggle.textContent).toBe("显示视频");

    const auto = window.document.querySelector(".auto");
    let resolvePreload;
    const autoPlayer = window.iframePlayer.mount(auto, {
        mount: ".stage",
        src: "https://example.test/auto",
        toggle: ".toggle",
        autoExpand: true,
    });
    autoPlayer.preload.add(() => {
        const { promise, resolve } = Promise.withResolvers();
        resolvePreload = resolve;
        return promise;
    });
    await flushMicrotasks();
    // preload 尚未结束前不自动展开
    expect(auto.classList.contains("onshow")).toBe(false);

    resolvePreload();
    await flushMicrotasks();
    expect(auto.classList.contains("onshow")).toBe(true);
    expect(auto.querySelector(".stage").style.display).not.toBe("none");
    expect(auto.querySelector(".toggle").textContent).toBe("隐藏视频");
    expect(auto.getAttribute("style")).toBeNull();
    expect(latestObserver().observe).toHaveBeenCalledWith(autoPlayer.iframe);
});

it("支持进入宽屏、退出宽屏与窗口 resize 时按比例重算尺寸", () => {
    const { window, $ } = createEnvironment(`
        <div id="mw-content-text" data-mock-width="1000">
            <div class="wrapper" data-mock-width="1000">
                <div class="video" data-mock-width="665" data-mock-height="441">
                    <div class="title" data-mock-height="30"><span class="widescreen">显示宽屏</span></div>
                    <div class="stage" data-mock-width="651" data-mock-height="411"></div>
                </div>
            </div>
        </div>
    `, { mockLayout: true });

    const root = window.document.querySelector(".video");
    const button = window.document.querySelector(".widescreen");
    const player = window.iframePlayer.mount(root, {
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

    // 未展开时点击宽屏无效
    button.click();
    expect(root.classList.contains("widescreen")).toBe(false);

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
    window.document.querySelector(".wrapper").dataset.mockWidth = "800";
    $(window).trigger("resize");
    expect(root.style.width).toBe("100%");
    expect(Number.parseFloat(root.style.height)).toBeCloseTo(730 * 9 / 16 + (441 - 665 * 9 / 16), 3);
    expect(player.container.style.maxHeight).toBe("calc(100% + 34px)");

    // 处于宽屏状态时收起，应自动退出宽屏并清除根容器内联样式
    player.collapse();
    expect(root.classList.contains("onshow")).toBe(false);
    expect(root.classList.contains("widescreen")).toBe(false);
    expect(root.getAttribute("style")).toBeNull();

    // 再次展开（先锁住根容器宽度为 stage 的 651px）并测试通过宽屏按钮退出宽屏，恢复原有尺寸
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
