import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/Toggle/script.js", import.meta.url), "utf8");
const button = '<span class="toggle-template-container" data-custom-parent="true">展开/折叠</span>';
const panel = '<div class="mw-collapsible mw-collapsed mw-customcollapsible-body toggle-template-button">提交说明</div>';
const list = `<ul><li>最新修订 ${button}</li><li>其他说明</li></ul>`;
const fixture = `<div class="infoBoxText">${list}<div></div>${panel}</div>`;

const init = async (markup, phase = "widget") => {
    const { window } = new JSDOM(markup, { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const advance = vi.fn();
    const makeCollapsible = vi.fn(function (options = {}) {
        return this.each(function () {
            const $panel = $(this);
            if ($panel.data("mw-made-collapsible")) {
                return;
            }
            const id = $panel.attr("id") || "";
            const $custom = options.$customTogglers ?? (id.startsWith("mw-customcollapsible-")
                ? $(`.${id.replace("mw-customcollapsible-", "mw-customtoggle-")}`).addClass("mw-customtoggle")
                : $());
            const $content = $custom.length ? $panel : $panel.wrapInner('<div class="mw-collapsible-content"></div>').children();
            const $trigger = $custom.length ? $custom : $("<button>").addClass("mw-collapsible-toggle-default").prependTo($panel);
            const setExpanded = (expanded) => {
                $panel.toggleClass("mw-collapsed", !expanded);
                if (!$custom.length) {
                    $trigger.attr("aria-expanded", expanded ? "true" : "false");
                }
                $panel.trigger(expanded ? "beforeExpand.mw-collapsible" : "beforeCollapse.mw-collapsible");
                if (expanded) {
                    advance($panel.css("display"));
                }
                $content.toggle(expanded);
                $panel.trigger(expanded ? "afterExpand.mw-collapsible" : "afterCollapse.mw-collapsible");
            };
            $trigger.attr({ tabindex: "0", "aria-expanded": "true" }).on("click keydown", (event) => {
                if (event.type === "keydown" && event.which !== 13 && event.which !== 32) {
                    return;
                }
                setExpanded($panel.hasClass("mw-collapsed"));
            });
            $panel.data("mw-made-collapsible", true).data("mw-collapsible", {
                expand: () => setExpanded(true),
                collapse: () => setExpanded(false),
            });
            if ($panel.hasClass("mw-collapsed")) {
                setExpanded(false);
            }
        });
    });
    $.fn.makeCollapsible = makeCollapsible;
    const $trigger = $(".toggle-template-container");
    const $panel = $(".toggle-template-button");
    const using = vi.fn(() => {
        if (phase === "during") {
            $panel.makeCollapsible();
        }
        return Promise.resolve();
    });
    Object.assign(window, { $, mw: { loader: { using } } });
    if (phase === "early") {
        $panel.makeCollapsible();
        makeCollapsible.mockClear();
    }
    window.eval(source);
    await window.RLQ[0][1]();
    return { window, $, $trigger, $panel, makeCollapsible, using, advance };
};

it.each(["widget", "early", "during"])("connects the list toggle when initialized in phase %s", async (phase) => {
    const { window, $, $trigger, $panel, makeCollapsible, advance } = await init(fixture, phase);
    try {
        expect($trigger.attr("aria-controls")).toBe($panel.attr("id"));
        expect($trigger.attr("aria-expanded")).toBe("false");
        expect($trigger.attr("tabindex")).toBe("0");
        expect(makeCollapsible).toHaveBeenCalledTimes(phase === "early" ? 0 : 1);
        $trigger.trigger($.Event("keydown", { key: "Enter", which: 13 }));
        expect($panel.hasClass("mw-collapsed")).toBe(false);
        expect(advance).toHaveBeenCalledTimes(1);
        expect(advance.mock.calls[0][0]).not.toBe("none");
        expect($trigger.attr("aria-expanded")).toBe("true");
        $trigger.trigger($.Event("keydown", { key: " ", which: 32 }));
        expect($panel.hasClass("mw-collapsed")).toBe(true);
        expect($panel.css("display")).toBe("none");
        expect($trigger.attr("aria-expanded")).toBe("false");
    } finally {
        window.close();
    }
});

it.each(["widget", "early"])("keeps an existing panel ID in phase %s", async (phase) => {
    const { window, $trigger, $panel } = await init(fixture.replace('<div class="mw-collapsible', '<div id="keep-id" class="mw-collapsible'), phase);
    try {
        expect($panel.attr("id")).toBe("keep-id");
        expect($trigger.attr("aria-controls")).toBe("keep-id");
        $trigger.trigger("click");
        expect($trigger.attr("aria-expanded")).toBe("true");
    } finally {
        window.close();
    }
});

it.each([list, `<p>${button}</p>`])("does not cross into another toggle's panel", async (nextTrigger) => {
    const { window, $trigger, $panel } = await init(list + nextTrigger + panel);
    try {
        expect($trigger.first().attr("aria-controls")).toBeUndefined();
        expect($trigger.first().hasClass($panel.attr("id").replace("mw-customcollapsible-", "mw-customtoggle-"))).toBe(false);
        $panel.makeCollapsible();
        $trigger.first().trigger("click");
        expect($panel.hasClass("mw-collapsed")).toBe(true);
        $trigger.last().trigger("click");
        expect($panel.hasClass("mw-collapsed")).toBe(false);
    } finally {
        window.close();
    }
});

it("keeps regular sibling toggles native and leaves ambiguous lists untouched", async () => {
    const normal = await init(`<p>${button}</p>${panel}`);
    const ambiguous = await init(`<ul><li>${button}</li><li>${button}</li></ul>${panel}`);
    try {
        expect(normal.using).not.toHaveBeenCalled();
        expect(normal.$trigger.hasClass(normal.$panel.attr("id").replace("mw-customcollapsible-", "mw-customtoggle-"))).toBe(true);
        normal.$panel.makeCollapsible();
        normal.$trigger.trigger("click");
        expect(normal.$panel.hasClass("mw-collapsed")).toBe(false);
        expect(ambiguous.$panel.attr("id")).toBeUndefined();
        expect(ambiguous.using).not.toHaveBeenCalled();
    } finally {
        normal.window.close();
        ambiguous.window.close();
    }
});
