import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const openWidget = async (name, markup, traditional, fail = false) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    ({ window } = new JSDOM(markup, { runScripts: "outside-only", url: "https://example.org/" }));
    window.$ = jQueryFactory(window);
    window.wgULS = (hans, hant) => traditional ? hant : hans;
    window.oouiDialog = { alert: vi.fn() };
    window.prompt = vi.fn();
    let run;
    window.mw = {
        hook: () => ({ add: (listener) => {
            if (fail) {
                throw new Error("init failed");
            }
            run = listener;
        } }),
    };
    // 已迁移到公共库的微件在回调里直接使用全局的 iframePlayer，需要先加载公共库。
    if (source.includes("ext.gadget.libIframePlayer")) {
        loadIframePlayer(window);
    }
    window.eval(source);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.site-lib");
    initialize();
    run?.();
};

it.each([
    ["AppleMusic", "appleMusic", "123", "著作权提示", "著作權提示", "随机30秒", "隨機 30 秒"],
    ["Music163", "music163", "123", "著作权提示", "著作權提示", "网易云音乐", "網易雲音樂"],
    ["Spotify", "spotify", "spotify:track:4uLU6hMCjMI75M1A2tKUQC", "著作权提示", "著作權提示", "非会员", "非會員"],
])("opens the %s notice in the selected variant", async (name, prefix, id, hansLabel, hantLabel, hansMessage, hantMessage) => {
    for (const traditional of [false, true]) {
        await openWidget(name, `<div class="${prefix}" data-id="${id}"></div>`, traditional);
        const trigger = window.document.querySelector(`.${prefix}CopyrightNotice`);
        expect(trigger.textContent).toBe(traditional ? hantLabel : hansLabel);
        expect(window.oouiDialog.alert).not.toHaveBeenCalled();
        trigger.click();
        expect(window.oouiDialog.alert).toHaveBeenCalledOnce();
        const [[message]] = window.oouiDialog.alert.mock.calls;
        expect(message).toContain(traditional ? hantMessage : hansMessage);
        expect(message).toContain("<br>");
        window.close();
    }
});

it("shows the translated Bandcamp invalid-layout alert only once", async () => {
    const item = '<div class="bandcamp" data-id="123" data-layout="not-valid"></div>';
    await openWidget("Bandcamp", item + item, true);
    expect(window.oouiDialog.alert).toHaveBeenCalledExactlyOnceWith("有 Bandcamp 模板未填寫有效的 layout 參數，請更正！");
});

it.each(["AcfunVideo", "YoukuVideo", "Soundcloud"])("translates the %s error prompt but preserves its diagnostics", async (name) => {
    await openWidget(name, "", true, true);
    expect(window.prompt).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("請複製以下內容"),
        expect.stringContaining("init failed"),
    );
});
