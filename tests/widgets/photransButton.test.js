import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test } from "vitest";

const source = await readFile(new URL("../../widgets/zh/PhotransButton/script.js", import.meta.url), "utf8");
const style = await readFile(new URL("../../widgets/zh/PhotransButton/style.css", import.meta.url), "utf8");
const emptyMarker = '<span id="photrans-button" data-to-visible="開啟注音" data-to-hidden="關閉注音"></span>';
const shell = '<span class="photrans-button-control" style="display:none">[<a href="#photrans-button">切換注音</a>]</span>';
const newMarker = emptyMarker.replace("></span>", `>${shell}</span>`);

test.each([["template shell", newMarker], ["cached markup", emptyMarker]])("%s keeps legacy PB1 page-wide behavior", (_name, markup) => {
    const { window } = new JSDOM(`<style>${style}</style><ruby class="photrans">前<rt>before</rt></ruby><div>${markup}</div>
        <div><div>${newMarker}</div><ruby class="photrans">後<rt>after</rt></ruby><ruby>旁<rt>ordinary</rt></ruby></div>`, { runScripts: "outside-only" });
    try {
        const { document } = window;
        window.$ = jQueryFactory(window);
        const [first, second] = document.querySelectorAll('[id="photrans-button"]');
        const existing = first.querySelector("a");
        window.eval(source);
        const init = window.RLQ[0][1];
        init();
        init();

        const link = first.querySelector("a");
        if (existing) {
            expect(link).toBe(existing);
            expect(first.querySelector(".photrans-button-control").style.display).not.toBe("none");
        }
        expect(first.textContent).toBe("[關閉注音]");
        expect(first.querySelectorAll("a")).toHaveLength(1);
        expect(second.querySelector(".photrans-button-control").style.display).toBe("none");
        expect(window.$(link).triggerHandler("click")).toBeUndefined();

        const displays = () => [...document.querySelectorAll("rt")].map((rt) => window.getComputedStyle(rt).display === "none");
        expect(displays()).toEqual([false, false, false]);
        const firstClick = new window.MouseEvent("click", { bubbles: true, cancelable: true });
        expect(link.dispatchEvent(firstClick)).toBe(false);
        expect(first.textContent).toBe("[開啟注音]");
        expect(displays()).toEqual([true, true, false]);
        link.click();
        expect(first.textContent).toBe("[關閉注音]");
        expect(displays()).toEqual([false, false, false]);
    } finally {
        window.close();
    }
});
