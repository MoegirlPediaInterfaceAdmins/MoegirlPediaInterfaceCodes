import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const openWidget = async (name, markup, traditional, fail = false, setup) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    ({ window } = new JSDOM(markup, { runScripts: "outside-only", url: "https://example.org/" }));
    window.$ = jQueryFactory(window);
    window.wgULS = (hans, hant) => traditional ? hant : hans;
    window.oouiDialog = { alert: vi.fn() };
    window.prompt = vi.fn();
    let run;
    window.mw = {
        config: { get: () => 2 },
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
    setup?.(window.$);
    window.eval(source);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.site-lib");
    await initialize();
    run?.();
    await new Promise((resolve) => window.$(resolve));
};

it.each([
    ["AppleMusic", "appleMusic", "123", "著作权提示", "著作權提示", "随机30秒", "隨機 30 秒"],
    ["Music163", "music163", "123", "著作权提示", "著作權提示", "部分歌曲受著作权限制", "部分歌曲受著作權限制"],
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

it.each([
    ["AcfunVideo", "acfun-video-container"],
    ["YoukuVideo", "youku-video-container"],
])("renders %s's invalid ID in traditional Chinese", async (name, prefix) => {
    await openWidget(name, `<div class="${prefix}" data-id="bad/id"></div>`, true);
    expect(window.document.querySelector("i")?.textContent).toBe("ID 錯誤");
});

it("localizes the Youku default title but preserves an explicit title", async () => {
    const item = (title = "") => `<div class="youku-video-container" data-id="X1234" data-title="${title}">
        <span class="youku-title"></span><div class="youku-iframe-container"></div>
    </div>`;
    await openWidget("YoukuVideo", item() + item("我填写的原标题"), true);
    expect([...window.document.querySelectorAll(".youku-title a")].map((element) => element.textContent))
        .toEqual(["Youku 影片：X1234", "我填写的原标题"]);
});

it("translates Tencent's missing ID message", async () => {
    await openWidget("QQVideo", '<div class="qqVideo"></div>', true);
    expect(window.document.querySelector(".qqVideo.error")?.innerText).toBe("Template:QQVideo: ID 未設定！");
});

it("translates the Music163 player tooltip", async () => {
    await openWidget("Music163", '<div class="music163" data-id="123"></div>', true);
    expect(window.document.querySelector(".music163")?.title).toContain("網易雲音樂");
});

it.each([false, true])("translates Bilibili metadata status and parameter errors (traditional: %s)", async (traditional) => {
    let finish;
    const item = `<div class="bilibili-video-container" data-id="av1" data-page="bad" data-t="12" data-title="原始标题">
        <span class="bilibili-title"></span><div class="bilibili-iframe-container"></div>
    </div>`;
    await openWidget("BilibiliVideo", `${item}<div class="bilibili-video-container" data-id="bad/id"></div>`, traditional, false, ($) => {
        const request = $.Deferred();
        $.ajax = () => request.promise();
        finish = request.resolve;
    });
    const link = window.document.querySelector(".bilibili-title a");
    const start = traditional ? "[影片從0:12開始播放]" : "[视频从0:12开始播放]";
    expect(link?.textContent).toBe(`原始标题${start}${traditional ? "【影片資訊載入中……】" : "【视频信息加载中……】"}`);
    expect(window.document.body.textContent).toContain(traditional ? "下方填寫的參數 page 有誤" : "下方填写的参数 page 有误");
    expect(window.document.body.textContent).toContain(traditional ? "此處填寫的 ID 有誤" : "此处填写的id有误");
    finish({ code: 0, data: { title: "remote", pages: [{ cid: 1 }] } });
    await vi.waitFor(() => expect(link?.textContent).toBe(`原始标题 [1/1]${start}`));
    expect(new URL(link.href).searchParams.get("t")).toBe("12");
});
