import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/Toggle/script.js", import.meta.url), "utf8");
const button = '<span class="toggle-template-container" data-custom-parent="true">展开/折叠</span>';
const panel = '<div class="mw-collapsible mw-collapsed mw-customcollapsible-body toggle-template-button">提交说明</div>';
const fixture = `<div class="infoBoxText"><ul><li>最新修订 ${button}</li><li>其他说明</li></ul><div></div>${panel}</div>`;

const init = async (markup, { early = false } = {}) => {
    const { window } = new JSDOM(markup, { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const makeCollapsible = vi.fn(function () {
        const $panel = this;
        const id = $panel.attr("id")?.slice("mw-customcollapsible-".length);
        const $trigger = id ? $(`.mw-customtoggle-${id}`).addClass("mw-customtoggle") : $("<button>").addClass("mw-collapsible-toggle-default").prependTo($panel);
        const setExpanded = (expanded) => {
            $panel.toggleClass("mw-collapsed", !expanded);
            $trigger.attr("aria-expanded", String(expanded));
            if (id) {
                $panel.toggle(expanded);
            }
            $panel.trigger(expanded ? "afterExpand.mw-collapsible" : "afterCollapse.mw-collapsible");
        };
        $trigger.on("click", () => setExpanded($panel.hasClass("mw-collapsed")));
        $panel.data("mw-made-collapsible", true).data("mw-collapsible", {
            expand: () => setExpanded(true),
            collapse: () => setExpanded(false),
        });
        return this;
    });
    $.fn.makeCollapsible = makeCollapsible;
    const using = vi.fn(async () => {});
    Object.assign(window, { $, mw: { loader: { using } } });
    const $trigger = $(".toggle-template-container");
    const $panel = $(".toggle-template-button");
    if (early) {
        $panel.makeCollapsible();
        makeCollapsible.mockClear();
    }
    window.eval(source);
    await window.RLQ[0][1]();
    return { window, $, $trigger, $panel, makeCollapsible, using };
};

it.each([false, true])("connects the GHIACode list toggle with initialization order %s", async (early) => {
    const { window, $, $trigger, $panel, makeCollapsible } = await init(fixture, { early });
    try {
        expect($panel.attr("id")).toBeTruthy();
        expect($trigger.attr("aria-controls")).toBe($panel.attr("id"));
        expect(makeCollapsible).toHaveBeenCalledTimes(early ? 0 : 1);
        $trigger.trigger("click");
        expect($panel.hasClass("mw-collapsed")).toBe(false);
        expect($panel.css("display")).not.toBe("none");
        expect($trigger.attr("aria-expanded")).toBe("true");
        if (early) {
            $trigger.trigger($.Event("keydown", { key: " " }));
        } else {
            $trigger.trigger("click");
        }
        expect($panel.hasClass("mw-collapsed")).toBe(true);
        expect($panel.css("display")).toBe("none");
        expect($trigger.attr("aria-expanded")).toBe("false");
    } finally {
        window.close();
    }
});

it("leaves normal siblings to MediaWiki and does not pair an ambiguous list", async () => {
    const normal = await init(`<p>${button}</p>${panel}`);
    const ambiguous = await init(`<ul><li>${button}</li><li>${button}</li></ul>${panel}`);
    try {
        expect(normal.$panel.attr("id")).toBeTruthy();
        expect(normal.using).not.toHaveBeenCalled();
        expect(ambiguous.$panel.attr("id")).toBeUndefined();
        expect(ambiguous.using).not.toHaveBeenCalled();
    } finally {
        normal.window.close();
        ambiguous.window.close();
    }
});
