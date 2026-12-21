import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildGadget } from "#build/rolldown";
import { vi } from "vitest";

// CI 在 build:artifacts 之前运行 test:unit，不能假设 dist/_generated 已存在，
// 因此在测试进程内直接从源码包入口打包一次并复用结果。
const libEntry = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "packages",
    "libIframePlayer",
    "src",
    "index.ts",
);
const { js: libSource, css: libCss } = await buildGadget(libEntry, { css: true });

export const injectPlayerStyles = (window, widgetCss = "") => {
    const style = window.document.createElement("style");
    style.textContent = widgetCss ? `${libCss}\n${widgetCss}` : libCss;
    window.document.head.append(style);
};

export const loadIframePlayer = (window, { withIntersectionObserver = true } = {}) => {
    const observers = [];

    class MockIntersectionObserver {
        constructor(listener) {
            this.listener = listener;
            this.targets = new Set();
            observers.push(this);
        }

        observe = vi.fn((target) => {
            this.targets.add(target);
        });

        unobserve = vi.fn((target) => {
            this.targets.delete(target);
        });

        disconnect = vi.fn(() => {
            this.targets.clear();
        });

        trigger(target, isIntersecting) {
            this.listener([{ target, isIntersecting }]);
        }

        triggerAll(isIntersecting) {
            for (const target of [...this.targets]) {
                this.trigger(target, isIntersecting);
            }
        }
    }

    class MockIntersectionObserverEntry {
        get isIntersecting() {
            return false;
        }
    }

    if (withIntersectionObserver) {
        window.IntersectionObserver = MockIntersectionObserver;
        window.IntersectionObserverEntry = MockIntersectionObserverEntry;
    } else {
        Reflect.deleteProperty(window, "IntersectionObserver");
        Reflect.deleteProperty(window, "IntersectionObserverEntry");
    }
    window.wgULS ||= (hans) => hans;
    window.eval(libSource);
    return {
        observers,
        latestObserver: () => observers.at(-1),
    };
};
