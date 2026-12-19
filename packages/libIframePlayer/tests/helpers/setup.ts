import jquery from "jquery";
import { beforeEach, vi } from "vitest";

jquery.fx.off = true;

class MockIntersectionObserverEntry implements IntersectionObserverEntry {
    declare readonly isIntersecting: boolean;
    readonly boundingClientRect = new DOMRectReadOnly(0, 0, 0, 0);
    readonly intersectionRatio = 0;
    readonly intersectionRect = new DOMRectReadOnly(0, 0, 0, 0);
    readonly rootBounds = null;
    readonly target = document.createElement("div");
    readonly time = 0;
}

// 必须定义在 prototype 上，供 observer.ts 的 Reflect.has(entryPrototype, "isIntersecting") 检测。
Reflect.defineProperty(MockIntersectionObserverEntry.prototype, "isIntersecting", {
    value: false,
    configurable: true,
});

beforeEach(() => {
    vi.stubGlobal("$", jquery);
    vi.stubGlobal("jQuery", jquery);
    vi.stubGlobal("wgULS", (hans: string) => hans);
    vi.stubGlobal("IntersectionObserverEntry", MockIntersectionObserverEntry);
});
