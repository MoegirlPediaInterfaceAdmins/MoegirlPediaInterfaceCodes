import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import moment from "moment";
import { afterEach, expect, it, vi } from "vitest";

let window;
afterEach(() => window?.close());

const openWidget = async (name, html) => {
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://example.org/" }));
    window.$ = jQueryFactory(window);
    window.eval(await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8"));
    return window.RLQ[0][1];
};

it("keeps valid Akalin controls working after a malformed selector", async () => {
    const run = await openWidget("Akalin", `
        <div id="mw-content-text"><div class="mw-parser-output">
            <div class="akalinController" data-selector="[" data-default-opacity="0.1"></div>
            <div class="akalinController" data-selector=".sample" data-default-opacity="0.4"></div>
            <span class="sample"></span>
        </div></div>
        <span class="sample"></span>
    `);
    await run();
    const [inside, outside] = window.document.querySelectorAll(".sample");
    expect(inside.style.opacity).toBe("0.4");
    expect(outside.style.opacity).toBe("");
});

it.each([true, false])("delegates Akalin styling to TemplateStyles when present (%s)", async (hasStyles) => {
    const run = await openWidget("Akalin", `
        ${hasStyles ? "<style>.mw-parser-output .akalinController > input[type=range] { width: 100%; max-width: 30em; } .mw-parser-output .akalinController .akalinValuePadding { visibility: hidden; }</style>" : ""}
        <div id="mw-content-text"><div class="mw-parser-output">
            <div class="akalinController" data-selector=".sample" data-default-opacity="0.4"></div>
            <span class="sample" style="transition: color 1s"></span>
        </div></div>
    `);
    const transition = vi.spyOn(window, "setTimeout");
    await run();
    const { document } = window;
    const range = document.querySelector(".akalinController > input");
    const target = document.querySelector(".sample");
    const readPadding = () => document.querySelector(".akalinValuePadding");
    expect(range.value).toBe("40");
    expect(target.style.opacity).toBe("0.4");
    expect(range.style.width).toBe(hasStyles ? "" : "100%");
    expect(range.style.maxWidth).toBe(hasStyles ? "" : "30em");
    expect(window.getComputedStyle(range).width).toBe("100%");
    expect(window.getComputedStyle(range).maxWidth).toBe("480px");
    transition.mock.calls.find(([, delay]) => delay === 300)[0]();
    expect(target.style.transition).toBe("color 1s");

    range.value = "5";
    range.dispatchEvent(new window.Event("input"));
    expect(target.style.opacity).toBe("0.05");
    expect(readPadding().textContent).toBe("00");
    expect(readPadding().getAttribute("aria-hidden")).toBe("true");
    expect(readPadding().style.visibility).toBe(hasStyles ? "" : "hidden");
    expect(window.getComputedStyle(readPadding()).visibility).toBe("hidden");
});

it("retains the Akalin fallback when an initially hidden ancestor is later shown", async () => {
    const run = await openWidget("Akalin", `
        <div id="mw-content-text"><div class="mw-parser-output">
            <div class="hidden-ancestor" style="visibility: hidden">
                <div class="akalinController" data-selector=".sample" data-default-opacity="0.4"></div>
            </div>
            <span class="sample"></span>
        </div></div>
    `);
    await run();
    const { document } = window;
    const range = document.querySelector(".akalinController > input");
    document.querySelector(".hidden-ancestor").style.visibility = "visible";
    expect(range.style.width).toBe("100%");
    expect(range.style.maxWidth).toBe("30em");
    expect(window.getComputedStyle(document.querySelector(".akalinValuePadding")).visibility).toBe("hidden");
    range.value = "9";
    range.dispatchEvent(new window.Event("input"));
    const padding = document.querySelector(".akalinValuePadding");
    expect(padding.textContent).toBe("00");
    expect(window.getComputedStyle(padding).visibility).toBe("hidden");
});

it("uses the exact preference fragment, including punctuation, and highlights only gadget settings", async () => {
    const run = await openWidget("GadgetsPreferencesToc", `
        <div id="mw-prefsection-gadgets"><span id="mw-input-wpgadget-test.one"></span></div>
        <span id="mw-input-wpgadget-other"></span>
    `);
    window.$.getScript = vi.fn().mockResolvedValue(null);
    window.mw = { config: { get: () => "vector" }, loader: { using: vi.fn() } };
    window.wgULS = (hans) => hans;
    window.location.hash = "#mw-input-wpgadget-test%2Eone";
    await run();
    expect(window.document.querySelector(".highlight").id).toBe("mw-input-wpgadget-test.one");
    window.location.hash = "#mw-input-wpgadget-other";
    window.$(window).trigger("hashchange");
    expect(window.document.querySelector(".highlight")).toBeNull();
});

it("isolates incomplete banners, defaults invalid intervals and tracks the active slide across controls", async () => {
    const run = await openWidget("Carousel", `
        <div class="ActivityBannerContainer"></div>
        <div class="ActivityBannerContainer" data-scroll-time="0" style="width: 120px; height: 80px;">
            <div class="ActivityBannerImages"><i></i><i></i><i></i></div>
            <div class="ActivityBannerSwitcher"><i></i><i></i><i></i></div>
            <button class="ActivityBannerArrow left"></button>
            <button class="ActivityBannerArrow right"></button>
        </div>
    `);
    const timer = vi.spyOn(window, "setInterval").mockReturnValue(1);
    run();
    expect(timer).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 3000);
    const { document } = window;
    const box = document.querySelector(".ActivityBannerImages");
    document.querySelector(".ActivityBannerSwitcher > :nth-child(2)").click();
    document.querySelector(".right").click();
    expect(box.style.left).toBe("-240px");
    timer.mock.calls[0][0]();
    expect(box.style.left).toBe("0px");
    document.querySelector(".left").click();
    expect(box.style.left).toBe("-240px");
});

it("handles late Countdown nodes without interrupting their neighbors", async () => {
    const run = await openWidget("Countdown", '<span class="countdownNode"></span>');
    window.moment = moment;
    const timer = vi.spyOn(window, "setInterval").mockReturnValue(1);
    run();
    const { document } = window;
    expect(document.querySelector(".countdownNode").classList.contains("disabled")).toBe(true);
    document.body.insertAdjacentHTML("beforeend", '<span class="countdownNode" data-target="2020-01-01" data-before="过去了$1"></span>');
    timer.mock.calls[0][0]();
    expect(document.body.lastElementChild.textContent).toMatch(/^过去了\d+/);
});
