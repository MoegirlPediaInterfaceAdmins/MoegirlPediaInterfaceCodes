import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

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

test("本地存储不可用时读取、列键与删除按无缓存降级", () => {
    const window = setup();
    try {
        window.console.error = vi.fn();
        Reflect.defineProperty(window, "localStorage", {
            configurable: true,
            get: () => {
                throw new window.DOMException("Storage is disabled", "SecurityError");
            },
        });
        const storage = new window.LocalObjectStorage("NoStorage", { expires: [10, "minutes"] });
        expect(storage.getItem("missing", "fallback")).toBe("fallback");
        expect(storage.getItem("missing")).toBeNull();
        expect(storage.getAllKeys()).toEqual([]);
        expect(storage.length).toBe(0);
        expect(storage.key(0)).toBeUndefined();
        expect(() => storage.removeItem("missing")).not.toThrow();
        expect(() => storage.clear()).not.toThrow();
        expect(() => storage.setItem("value", { a: 1 })).not.toThrow();
    } finally {
        window.close();
    }
});

test("存储访问抛错时仍返回降级结果且不中断调用方", () => {
    const window = setup();
    try {
        window.console.error = vi.fn();
        const storage = new window.LocalObjectStorage("ThrowStorage");
        storage.setItem("value", { a: 1 });
        vi.spyOn(window.Storage.prototype, "getItem").mockImplementation(() => {
            throw new window.DOMException("Storage is disabled", "SecurityError");
        });
        vi.spyOn(window.Storage.prototype, "removeItem").mockImplementation(() => {
            throw new window.DOMException("Storage is disabled", "SecurityError");
        });
        expect(storage.getItem("value", "fallback")).toBe("fallback");
        expect(storage.getAllKeys()).toEqual(["value"]);
        expect(storage.length).toBe(1);
        expect(storage.key(0)).toContain("/ThrowStorage/value");
        expect(() => storage.removeItem("value")).not.toThrow();
        expect(() => storage.clear()).not.toThrow();
    } finally {
        window.close();
    }
});

test("clear 遇到单个键删除失败时继续清理其余键且不影响其他命名空间", () => {
    const window = setup();
    try {
        window.console.error = vi.fn();
        const storage = new window.LocalObjectStorage("ClearStorage");
        storage.setItem("first", 1);
        storage.setItem("second", 2);
        const other = new window.LocalObjectStorage("OtherStorage");
        other.setItem("keep", 3);
        const originalRemoveItem = window.Storage.prototype.removeItem;
        let failed = false;
        vi.spyOn(window.Storage.prototype, "removeItem").mockImplementation((key) => {
            if (!failed && key.includes("/ClearStorage/")) {
                failed = true;
                throw new window.DOMException("Storage is disabled", "SecurityError");
            }
            Reflect.apply(originalRemoveItem, window.localStorage, [key]);
        });
        expect(() => storage.clear()).not.toThrow();
        expect(failed).toBe(true);
        expect(storage.getAllKeys()).toEqual(["first"]);
        expect(other.getAllKeys()).toEqual(["keep"]);
    } finally {
        window.close();
    }
});
