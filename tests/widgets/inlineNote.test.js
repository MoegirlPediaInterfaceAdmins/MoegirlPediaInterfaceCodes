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
