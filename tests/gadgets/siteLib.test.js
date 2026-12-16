import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { afterEach, expect, test } from "vitest";

const source = await readFile(new URL("../../src/gadgets/site-lib/Gadget-site-lib.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = () => {
    const { window } = new JSDOM("", {
        url: "https://zh.moegirl.org.cn/",
        runScripts: "outside-only",
    });
    currentWindow = window;
    window.mw = {
        log: {
            deprecate: () => {},
        },
        config: {
            get: (keys) => Array.isArray(keys) ? { wgNamespaceNumber: 0, wgNamespaceIds: {} } : undefined,
        },
        util: {},
    };
    window.eval(source);
    return window.wgUXS;
};

test("wgUXS 在空字符串与缺省参数组合时仍返回字符串", () => {
    const wgUXS = load();

    expect(wgUXS("zh-hans", "", undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined)).toBe("");
    expect(wgUXS("zh-hans", "")).toBe("");
    expect(wgUXS("unknown")).toBe("");
});

test("wgUXS 保持现有繁简回退顺序", () => {
    const wgUXS = load();

    expect(wgUXS("zh-hans", "", "HANT")).toBe("HANT");
    expect(wgUXS("zh-hant", "HANS", "HANT")).toBe("HANT");
    expect(wgUXS("zh-cn", "", undefined, "CN")).toBe("CN");
    expect(wgUXS("zh", "", "HANT", undefined, "TW")).toBe("HANT");
});
