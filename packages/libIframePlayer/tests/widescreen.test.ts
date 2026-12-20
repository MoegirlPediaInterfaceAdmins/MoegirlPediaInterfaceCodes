import assert from "node:assert/strict";
import { describe, expect, it, vi } from "vitest";
import {
    createWidescreenRegistry,
    readDimensions,
    saveInlineStyles,
    setMaxHeight,
    setTrueHeight,
} from "#packages/libIframePlayer/src/widescreen.ts";

describe("widescreen helpers", () => {
    it("保存并精确恢复内联 CSS 声明（含 !important 优先级），并支持宽屏比例与高度上限计算", () => {
        const root = document.createElement("div");
        const child = document.createElement("div");
        root.append(child);
        document.body.append(root);

        const $root = $(root);
        const $child = $(child);
        $root.css({ width: "665px" });
        root.style.setProperty("width", "80%", "important");
        root.style.setProperty("margin", "4px");

        const restore = saveInlineStyles(root, ["width", "height"]);
        root.style.setProperty("width", "73%");
        root.style.setProperty("height", "500px");

        const original = readDimensions($root);
        setTrueHeight($root, 16 / 9, original);
        assert.equal(Number.parseFloat(root.style.height), Number($root.height()));

        setMaxHeight($root, $child);
        assert.match(child.style.maxHeight, /^calc\(100% [+-] \d+px\)$/);

        restore();
        assert.equal(root.style.getPropertyValue("width"), "80%");
        assert.equal(root.style.getPropertyPriority("width"), "important");
        assert.equal(root.style.getPropertyValue("height"), "");
        assert.equal(root.style.getPropertyValue("margin"), "4px");

        // 元素不可见导致 jQuery 返回 undefined 时回退到 0，避免拼出 NaN
        const widthSpy = vi.spyOn($.fn, "width").mockReturnValue(undefined);
        const heightSpy = vi.spyOn($.fn, "height").mockReturnValue(undefined);
        const outerSpy = vi.spyOn($.fn, "outerHeight").mockReturnValue(undefined);
        assert.deepEqual(readDimensions($root), { width: 0, height: 0 });
        setTrueHeight($root, 16 / 9, original);
        setMaxHeight($root, $child);
        assert.equal(child.style.maxHeight, "calc(100% - 1px)");
        widthSpy.mockRestore();
        heightSpy.mockRestore();
        outerSpy.mockRestore();
        root.remove();
    });

    it("共享单一 resize 监听，并在节点脱离文档时自动清理宽屏回调", () => {
        const rootA = document.createElement("div");
        const rootB = document.createElement("div");
        document.body.append(rootA, rootB);

        const registry = createWidescreenRegistry();
        const updateA = vi.fn();
        const updateB = vi.fn();
        registry.register(rootA, updateA);
        registry.register(rootB, updateB);

        $(window).trigger("resize");
        expect(updateA).toHaveBeenCalledTimes(1);
        expect(updateB).toHaveBeenCalledTimes(1);

        // rootA 脱离文档后，resize 自动移出注册表，不再持有已脱离文档的节点
        rootA.remove();
        $(window).trigger("resize");
        expect(updateA).toHaveBeenCalledTimes(1);
        expect(updateB).toHaveBeenCalledTimes(2);

        registry.unregister(updateB);
        $(window).trigger("resize");
        expect(updateB).toHaveBeenCalledTimes(2);
        rootB.remove();
    });
});
