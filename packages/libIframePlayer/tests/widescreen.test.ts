import assert from "node:assert/strict";
import { describe, it, vi } from "vitest";
import {
    applyDimensions,
    createDimensionsStore,
    readDimensions,
    setMaxHeight,
    setTrueHeight,
} from "#packages/libIframePlayer/src/widescreen.ts";

describe("widescreen helpers", () => {
    it("记录与恢复尺寸、按比例重算高度并处理空返回值回退", () => {
        const root = document.createElement("div");
        const child = document.createElement("div");
        root.append(child);
        document.body.append(root);

        const $root = $(root);
        const $child = $(child);
        $root.css({ width: "665px", height: "441px" });
        const store = createDimensionsStore();
        const original = readDimensions($root);
        store.remember(root, original);
        setTrueHeight($root, 16 / 9, original);
        assert.equal(Number.parseFloat(root.style.height), Number($root.height()));

        setMaxHeight($root, $child);
        assert.match(child.style.maxHeight, /^calc\(100% [+-] \d+px\)$/);

        const restored = store.recall(root);
        assert.ok(restored);
        assert.deepEqual(restored, original);
        applyDimensions($root, restored);
        assert.equal(root.style.width, "665px");
        assert.equal(root.style.height, "441px");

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
});
