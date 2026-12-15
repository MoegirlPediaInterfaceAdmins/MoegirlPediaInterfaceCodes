import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { expect, test } from "vitest";

const source = await readFile(new URL("../../src/gadgets/LocalObjectStorage/Gadget-LocalObjectStorage.js", import.meta.url), "utf8");

const setup = () => {
    const { window } = new JSDOM("", { url: "https://example.test/", runScripts: "outside-only" });
    window.eval(source);
    return window;
};

test("带 flags 与转义斜杠的正则往返后保留 pattern 和 flags", () => {
    const window = setup();
    try {
        const storage = new window.LocalObjectStorage("RegExpTest");
        const original = new window.RegExp("a/b", "gims");
        storage.setItem("pattern", original);
        const restored = storage.getItem("pattern");
        expect(restored.source).toBe(original.source);
        expect(restored.flags).toBe(original.flags);
        expect(restored.test("A/B")).toBe(true);
    } finally {
        window.close();
    }
});

test("普通 JSON 值仍按原样往返", () => {
    const window = setup();
    try {
        const storage = new window.LocalObjectStorage("RegExpTest");
        storage.setItem("value", { nested: [1, "text", null] });
        expect(storage.getItem("value")).toEqual({ nested: [1, "text", null] });
    } finally {
        window.close();
    }
});
