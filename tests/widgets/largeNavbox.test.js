import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/LargeNavbox/script.js", import.meta.url), "utf8");

it("inherits only the current LargeNavbox title toggle's inline color", async () => {
    const { window } = new JSDOM(`
        <div class="navbox largeNavbox">
            <div class="navbox-title">
                <span class="mw-collapsible-toggle-default" style="color: var(--toggle-color) !important; font-size: 20px"></span>
            </div>
            <div class="navbox-list"></div>
        </div>
        <div class="navbox largeNavbox">
            <div class="navbox-title"></div>
            <div class="navbox-list">
                <span class="mw-collapsible-toggle-default" style="color: red"></span>
            </div>
        </div>
    `, { runScripts: "outside-only" });
    window.$ = jQueryFactory(window);
    window.eval(source);
    window.RLQ[0][1]();
    const { document } = window;
    await vi.waitFor(() => expect(document.querySelectorAll(".largeNavbox-toggle")).toHaveLength(2));
    const [styled, fallback] = document.querySelectorAll(".largeNavbox-toggle");
    expect(styled.style.color).toBe("var(--toggle-color)");
    expect(styled.style.getPropertyPriority("color")).toBe("important");
    expect(styled.style.fontSize).toBe("");
    expect(fallback.style.color).toBe("");
    window.close();
});
