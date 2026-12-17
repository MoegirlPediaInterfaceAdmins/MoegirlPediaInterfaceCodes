import { access, readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { expect, test } from "vitest";

const styleUrl = new URL("../../widgets/zh/PhotransButton/style.css", import.meta.url);
const scriptUrl = new URL("../../widgets/zh/PhotransButton/script.js", import.meta.url);

test("旧版 PhotransButton 只有 CSS，原生开关保留全页注音范围", async () => {
    await expect(access(scriptUrl)).rejects.toMatchObject({ code: "ENOENT" });
    const stylesheet = postcss.parse(await readFile(styleUrl, "utf8"));
    const reveal = stylesheet.nodes.find((node) => node.type === "rule" && node.selector.includes("mw-made-collapsible"));
    const suppress = stylesheet.nodes.find((node) => node.type === "rule" && node.selector.includes("#photrans-button > a"));
    const hideRuby = stylesheet.nodes.find((node) => node.type === "rule" && node.selector.includes("ruby.photrans"));
    const { window } = new JSDOM(`
        <ruby class="photrans">前<rt id="before">before</rt></ruby>
        <div><span id="first" class="mw-collapsible photrans-global-toggle" style="display:none"></span></div>
        <div><section><span id="second" class="mw-collapsible photrans-global-toggle" style="display:none"></span></section></div>
        <div><ruby class="photrans">後<rt id="after">after</rt></ruby><ruby>旁<rt id="ordinary">ordinary</rt></ruby></div>
    `);
    try {
        const { document } = window;
        const first = document.getElementById("first");
        const second = document.getElementById("second");
        const matches = (rule) => [...document.querySelectorAll(rule.selector)].map((element) => element.id);
        expect(matches(reveal)).toEqual([]);
        for (const panel of [first, second]) {
            const button = document.createElement("button");
            button.className = "mw-collapsible-toggle";
            panel.append(button);
            panel.classList.add("mw-made-collapsible");
        }
        expect(matches(reveal)).toEqual(["first", "second"]);
        expect(matches(suppress)).toEqual(["second"]);
        expect(matches(hideRuby)).toEqual([]);
        first.classList.add("mw-collapsed");
        expect(matches(hideRuby)).toEqual(["before", "after"]);
        first.classList.remove("mw-collapsed");
        expect(matches(hideRuby)).toEqual([]);

        const legacy = document.createElement("span");
        legacy.id = "photrans-button";
        document.body.append(legacy);
        expect(matches(suppress)).toEqual(["second"]);
        const legacyShell = document.createElement("span");
        legacyShell.append(document.createElement("a"));
        legacy.append(legacyShell);
        expect(matches(suppress)).toEqual(["second"]);
        legacy.append(document.createElement("a"));
        expect(matches(suppress)).toEqual(["first", "second"]);
    } finally {
        window.close();
    }
});
