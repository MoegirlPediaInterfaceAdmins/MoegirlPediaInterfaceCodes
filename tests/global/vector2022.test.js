import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/global/zh/Vector-2022.js", import.meta.url), "utf8");

const load = async (html) => {
    const { window } = new JSDOM(html, {
        url: "https://zh.moegirl.org.cn/",
        runScripts: "outside-only",
    });
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    window.setInterval = vi.fn(() => 1);
    Object.assign(window, {
        $,
        wgULS: (hans, hant) => hans ?? hant ?? "",
        mw: {
            loader: {
                using: vi.fn().mockResolvedValue(undefined),
            },
        },
    });
    await window.eval(source);
    return { window, $ };
};

test.each([
    ["缺少菜单", "<body></body>", () => {}],
    ["缺少链接", '<body><div class="vector-main-menu-action-content"><span>旧标签</span></div></body>', (window) => {
        expect(window.document.querySelector(".vector-main-menu-action-content span").textContent).toBe("旧标签");
    }],
    ["缺少标签", '<body><div class="vector-main-menu-action-content"><a href="/old" title="旧标题" target="_self">旧链接</a></div></body>', (window) => {
        const link = window.document.querySelector(".vector-main-menu-action-content a");
        expect(link.getAttribute("href")).toBe("/old");
        expect(link.getAttribute("title")).toBe("旧标题");
        expect(link.getAttribute("target")).toBe("_self");
    }],
])("%s 时跳过外观切换初始化且不修改已有元素", async (_, html, assertUnchanged) => {
    const { window } = await load(html);
    assertUnchanged(window);
});

test("菜单、链接和标签完整时更新外观切换入口", async () => {
    const { window } = await load('<body><div class="vector-main-menu-action-content"><a href="#">旧链接</a><span>旧标签</span></div></body>');

    const link = window.document.querySelector(".vector-main-menu-action-content a");
    const span = window.document.querySelector(".vector-main-menu-action-content span");
    expect(link.href).toBe("https://zh.moegirl.org.cn/?useskin=moeskin");
    expect(link.title).toBe("切换到MoeSkin");
    expect(link.target).toBe("_blank");
    expect(span.textContent).toBe("切换到MoeSkin");
});
