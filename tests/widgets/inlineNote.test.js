import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/InlineNote/script.js", import.meta.url), "utf8");

let window;
afterEach(() => {
    window?.close();
    vi.useRealTimers();
});

const setup = (markup) => {
    ({ window } = new JSDOM(markup, { runScripts: "outside-only" }));
    const $ = window.$ = jQueryFactory(window);
    const popups = [];
    window.OO = { ui: { PopupWidget: class {
        constructor(options) {
            this.$element = $("<div>").append(options.$content);
            popups.push(this);
        }

        toggle = vi.fn();
        updateDimensions = vi.fn();
    } } };
    const fire = vi.fn();
    window.mw = { hook: vi.fn(() => ({ fire })) };

    window.eval(source);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toEqual(["jquery", "oojs-ui-core"]);
    initialize();
    return { $, popups, fire };
};

const lines = [
    { top: 10, bottom: 30, left: 20, width: 80, height: 20 },
    { top: 30, bottom: 50, left: 20, width: 40, height: 20 },
];

it("scopes its delegated listener to new notes and preserves origin before moving dynamic content", () => {
    const { $, popups, fire } = setup('<span class="annotation">Old<span class="annotation-content">Old note</span></span><div id="toc" class="nopopups"></div>');
    const legacy = $(".annotation")[0];
    legacy.getClientRects = () => lines;
    $(legacy).trigger($.Event("mousemove", { clientY: 32 }));
    expect(popups).toHaveLength(0);
    expect(legacy.querySelector(".annotation-content").textContent).toBe("Old note");

    const trigger = $('<span class="moe-inline-note">New<span class="moe-inline-note-content"><a href="/target">Note</a></span></span>').appendTo("#toc")[0];
    trigger.getClientRects = () => lines;
    const note = trigger.querySelector(".moe-inline-note-content");
    fire.mockImplementation(($content) => {
        expect($content[0]).toBe(note);
        expect(note.parentElement).toBe(trigger);
        expect(note.hasAttribute("data-moe-annotation-popup-content")).toBe(true);
        expect($(note).data("annotationTooltipOrigin")).toMatchObject({
            ancestors: [trigger, $("#toc")[0], window.document.body, window.document.documentElement],
            noPopups: true,
            inToc: true,
        });
    });

    $(trigger).trigger($.Event("mousemove", { clientY: 32 }));
    expect(window.mw.hook).toHaveBeenCalledExactlyOnceWith("moegirl.annotation.beforeMove");
    expect(fire).toHaveBeenCalledOnce();
    expect(note.closest(".moe-inline-note-popup").parentElement).toBe(window.document.body);
    const marker = $(".moe-inline-note-marker")[0];
    expect([marker.style.left, marker.style.top, marker.style.height]).toEqual(["40px", "30px", "20px"]);
    expect(popups[0].toggle).toHaveBeenCalledWith(true);

    $(trigger).trigger($.Event("mousemove", { clientY: 17 }));
    expect(popups).toHaveLength(1);
    expect(marker.style.left).toBe("60px");
    expect(marker.style.top).toBe("10px");
    expect(popups[0].updateDimensions).toHaveBeenCalledTimes(2);
});

it("gives readers time to move into the popup and hides after leaving it", () => {
    vi.useFakeTimers();
    const { $, popups } = setup('<span class="moe-inline-note">New<span class="moe-inline-note-content">Note</span></span>');
    const $trigger = $(".moe-inline-note");
    $trigger[0].getClientRects = () => lines;
    $trigger.trigger($.Event("mousemove", { clientY: 12 }));

    $trigger.trigger("mouseleave");
    vi.advanceTimersByTime(250);
    popups[0].$element.trigger("mouseenter");
    vi.advanceTimersByTime(500);
    expect(popups[0].toggle).not.toHaveBeenCalledWith(false);

    popups[0].$element.trigger("mouseleave");
    vi.advanceTimersByTime(500);
    expect(popups[0].toggle).toHaveBeenLastCalledWith(false);
});

it("dismisses sticky touch hover on an outside tap without swallowing links or changing mouse behavior", () => {
    vi.useFakeTimers();
    const { $, popups } = setup(`
        <span class="moe-inline-note"><span class="label">New</span><span class="moe-inline-note-content"><a href="#destination">Note</a></span></span>
        <button class="outside">Outside</button>
    `);
    const $trigger = $(".moe-inline-note");
    $trigger[0].getClientRects = () => lines;
    const originalIs = $.fn.is;
    vi.spyOn($.fn, "is").mockImplementation(function (selector) {
        // 模拟触屏把 :hover 留在注解触发文字上的情况。
        return selector === ":hover" && this[0] === $trigger[0] || Reflect.apply(originalIs, this, [selector]);
    });
    const pointerDown = (target, pointerType = "touch") => target.dispatchEvent(new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerType,
    }));

    // 触屏点击触发文字后，浏览器补发兼容鼠标事件以打开浮层。
    expect(pointerDown($(".label")[0])).toBe(true);
    $trigger.trigger($.Event("mousemove", { clientY: 12 }));
    const [popup] = popups;
    expect(popup.toggle).toHaveBeenLastCalledWith(true);

    expect(pointerDown($(".label")[0])).toBe(true);
    const link = popup.$element.find("a")[0];
    const click = vi.fn();
    link.addEventListener("click", click);
    expect(pointerDown(link)).toBe(true);
    expect(link.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }))).toBe(true);
    expect(click).toHaveBeenCalledOnce();
    expect(popup.toggle).not.toHaveBeenCalledWith(false);

    const outside = $(".outside")[0];
    expect(pointerDown(outside, "mouse")).toBe(true);
    expect(popup.toggle).not.toHaveBeenCalledWith(false);
    $trigger.trigger("mouseleave");
    vi.advanceTimersByTime(500);
    expect(popup.toggle).not.toHaveBeenCalledWith(false);

    // 即使外部组件在冒泡阶段停止传播，触屏仍可关闭浮层。
    outside.addEventListener("pointerdown", (event) => event.stopPropagation());
    $trigger.trigger("mouseleave");
    expect(pointerDown(outside)).toBe(true);
    expect(popup.toggle).toHaveBeenLastCalledWith(false);
    vi.advanceTimersByTime(500);
    expect(popup.toggle.mock.calls).toEqual([[true], [false]]);

    $trigger.trigger($.Event("mousemove", { clientY: 12 }));
    expect(popups).toHaveLength(1);
    expect(popup.toggle).toHaveBeenLastCalledWith(true);
});
