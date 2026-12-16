import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/site-js/Gadget-site-js.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
    vi.restoreAllMocks();
});

test("site-js 的锚点解码失败不会中断后续初始化", async () => {
    const window = new JSDOM("<div id=\"mw-content-text\"></div>", {
        url: "https://zh.moegirl.org.cn/index.php?title=Test#%",
        runScripts: "outside-only",
    }).window;
    currentWindow = window;
    window.$ = jQueryFactory(window);
    window.libRequestAnimationFrame = {
        LibRequestAnimationFrame: class {
            request = (run) => {
                run();
            };
        },
    };
    vi.spyOn(window, "setInterval").mockImplementation(() => 0);
    const hooks = new Map();
    window.mw = {
        config: {
            get: (key) => ({
                wgUserGroups: [],
                wgNamespaceNumber: 0,
                wgAction: "view",
                wgCanonicalSpecialPageName: null,
            })[key],
        },
        hook: (name) => {
            if (!hooks.has(name)) {
                hooks.set(name, {
                    add: vi.fn(),
                    fire: vi.fn(),
                });
            }
            return hooks.get(name);
        },
        loader: { load: vi.fn() },
        user: { options: { get: () => "0" } },
    };
    window.eval(source);
    await vi.waitFor(() => expect(hooks.has("ve.activationComplete")).toBe(true));
    expect(hooks.get("ve.activationComplete").add).toHaveBeenCalledOnce();
});
