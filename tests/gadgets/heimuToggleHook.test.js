import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const heimuSource = await readFile(new URL("../../src/gadgets/HeimuToggle/Gadget-heimu-toggle.js", import.meta.url), "utf8");
const moeskinSource = await readFile(new URL("../../src/global/zh/Moeskin.js", import.meta.url), "utf8");

test.each([true, false])("黑幕切换重置 MoeSkin 的触屏点击状态（小工具先加载：%s）", async (gadgetFirst) => {
    const { window } = new JSDOM('<main id="mw-content-text"><span class="heimu"><span id="hidden-text">内容</span></span><span class="colormu" style="background-color:rgb(0, 0, 0)">色幕</span></main><aside id="buttons"></aside>', { url: "https://mzh.moegirl.org.cn/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        Object.assign(window, {
            $,
            wgULS: (hans) => hans,
            insertToBottomRightCorner: (text) => $("<button>", { text }).appendTo("#buttons"),
            mw: {
                hook: (name) => {
                    if (!hooks.has(name)) {
                        hooks.set(name, $.Callbacks("memory"));
                    }
                    return hooks.get(name);
                },
                loader: { using: () => Promise.resolve(), getState: () => "registered" },
                user: { options: { get: () => 0 } },
                config: { get: () => false },
                util: {},
                Title: {},
            },
        });
        if (gadgetFirst) {
            window.eval(heimuSource);
            await vi.waitFor(() => expect(window.document.querySelector("#heimu_toggle")).not.toBeNull());
            await window.eval(moeskinSource);
        } else {
            await window.eval(moeskinSource);
            window.eval(heimuSource);
            await vi.waitFor(() => expect(window.document.querySelector("#heimu_toggle")).not.toBeNull());
        }
        const clickHeimu = () => {
            const event = new window.MouseEvent("click", { bubbles: true, cancelable: true });
            Reflect.defineProperty(event, "pointerType", { value: "touch" });
            window.document.querySelector("#hidden-text").dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(clickHeimu()).toBe(true);
        expect(clickHeimu()).toBe(false);
        const event = vi.fn();
        window.mw.hook("moegirl.heimu.toggle").add(event);
        const toggle = window.document.querySelector("#heimu_toggle");
        toggle.click();
        expect(window.document.body.classList.contains("heimu_toggle_on")).toBe(true);
        expect(clickHeimu()).toBe(false);
        toggle.click();
        expect(window.document.body.classList.contains("heimu_toggle_on")).toBe(false);
        expect(event.mock.calls).toEqual([[true], [false]]);
        // 恢复隐藏后必须重新经历首次触屏点击，不延用上一次的点击状态。
        expect(clickHeimu()).toBe(true);
        expect(clickHeimu()).toBe(false);
        const lateListener = vi.fn();
        window.mw.hook("moegirl.heimu.toggle").add(lateListener);
        expect(lateListener).toHaveBeenCalledExactlyOnceWith(false);
        expect(hooks.has("heimu_toggle")).toBe(false);
        expect(hooks.has("moeskin.pagetools")).toBe(true);
        expect(hooks.has("moeskin.addPortletLink")).toBe(true);
    } finally {
        window.close();
    }
});
