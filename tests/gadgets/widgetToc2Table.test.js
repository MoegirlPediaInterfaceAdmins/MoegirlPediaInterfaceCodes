import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, it } from "vitest";

const source = await readFile(new URL("../../widgets/zh/Toc2Table/script.js", import.meta.url), "utf8");

it.each([
    ["vector-2022", "vector-toc-level-2", "vector-toc-link", "vector-toc-numb"],
    ["moeskin", "moe-toc-item", "anchor-link", "prefix"],
])("aligns nested heading numbers and leaves other TOCs alone on %s", (skin, item, link, number) => {
    const html = `<div id="toc2TableSetting" data-level="2"></div>
        <span id="other-number" class="tocnumber">2</span>
        <div class="${item}" style="padding-left:2em"><a class="${link}" href="#short"><span class="${number}">1.1</span>Short</a></div>
        <div class="${item}" style="padding-left:2em"><a class="${link}" href="#long"><span class="${number}">1.10</span>Long</a></div>`;
    const { window } = new JSDOM(html, { runScripts: "outside-only" });
    try {
        const { document } = window;
        const settings = document.querySelector("#toc2TableSetting");
        Object.assign(window, { $: jQueryFactory(window), mw: { config: { get: () => skin } } });
        window.eval(source);
        const render = window.RLQ[0][1];
        render();
        const table = document.querySelector("#toc2Table");
        expect(table.querySelectorAll(".tocnumber")).toHaveLength(2);
        expect(table.querySelector(".tocnumber > span").textContent).toBe("0");
        expect(table.querySelector('a[href="#long"] .tocnumber').textContent).toBe("1.10");
        expect(document.querySelector("#other-number").textContent).toBe("2");
        table.remove();

        settings.dataset.noNumber = "true";
        render();
        expect(document.querySelectorAll("#toc2Table .tocnumber")).toHaveLength(0);
        expect(document.querySelector("#other-number").textContent).toBe("2");
    } finally {
        window.close();
    }
});
