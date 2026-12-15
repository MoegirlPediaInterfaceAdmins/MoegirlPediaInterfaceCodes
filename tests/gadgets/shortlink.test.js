import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test } from "vitest";

const source = await readFile(new URL("../../src/gadgets/shortlink/Gadget-shortlink.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async (hash) => {
    const window = new JSDOM("", {
        url: `https://zh.moegirl.org.cn/index.php?title=Test${hash}`,
        runScripts: "outside-only",
    }).window;
    currentWindow = window;
    window.$ = jQueryFactory(window);
    window.wgULS = (hans) => hans;
    const copyTexts = [];
    const alerts = [];
    const link = window.$('<li><a href="#">短链接</a></li>')[0];
    window.mw = {
        config: {
            get: (keys) => {
                const values = {
                    wgArticleId: 1,
                    wgCurRevisionId: 2,
                    wgRevisionId: -1,
                    wgDiffOldId: -1,
                    wgDiffNewId: -1,
                    wgScriptPath: "",
                    skin: "vector-2022",
                };
                return Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, values[key]])) : values[keys];
            },
        },
        util: {
            addPortletLink: () => link,
        },
        widgets: {
            CopyTextLayout: class {
                constructor({ copyText }) {
                    copyTexts.push(copyText);
                    this.$element = window.$("<span>").text(copyText);
                }
            },
        },
    };
    window.OO = {
        ui: {
            alert: (panel, options) => {
                alerts.push({ panel, options });
            },
        },
    };
    window.eval(source);
    await window.$.ready;
    link.querySelector("a").click();
    return copyTexts;
};

test("短链接在 hash 无法解码时保留原片段并仍可复制", async () => {
    const copyTexts = await load("#%E0%A4%A");
    expect(copyTexts).toContain("[[Special:重定向/page/1#%E0%A4%A]]");
    expect(copyTexts).toContain("[[Special:固定链接/2#%E0%A4%A]]");
    expect(copyTexts).toContain("https://zh.moegirl.org.cn/?curid=1#%E0%A4%A");
});

test("短链接正常解码 hash 片段", async () => {
    const copyTexts = await load("#%E4%B8%AD%E6%96%87");
    expect(copyTexts).toContain("[[Special:重定向/page/1#中文]]");
});
