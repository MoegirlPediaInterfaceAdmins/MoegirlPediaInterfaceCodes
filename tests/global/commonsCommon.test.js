import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

test.each([
    ["", false],
    ["not a URL", false],
    ["https://example.org/", false],
    ["https://zh.moegirl.org.cn/Mainpage", true],
])("共享站来源为 %j 时仍初始化上传授权选项", async (referrer, showBack) => {
    const { window } = new JSDOM('<a id="back" style="display:none"></a><select id="wpLicense"><option></option><option>Copyright</option></select>', {
        url: "https://commons.moegirl.org.cn/Special:Upload",
        runScripts: "outside-only",
    });
    try {
        Reflect.defineProperty(window.document, "referrer", { value: referrer });
        const $ = jQueryFactory(window);
        Object.assign(window, { $, jQuery: $ });
        const config = {
            wgServer: window.location.origin,
            wgScriptPath: "",
            wgUserGroups: [],
            wgNamespaceNumber: -1,
            wgCanonicalSpecialPageName: "Upload",
        };
        window.mw = {
            config: { get: (key) => config[key] },
            loader: { using: vi.fn() },
            util: { getParamValue: () => null },
            hook: () => ({ add: vi.fn() }),
        };
        await window.eval(await readFile(new URL("../../src/global/commons/Common.js", import.meta.url), "utf8"));
        expect(window.document.querySelector("#wpLicense").value).toBe("Copyright");
        expect(window.document.querySelector("#back").style.display).toBe(showBack ? "" : "none");
    } finally {
        window.close();
    }
});
