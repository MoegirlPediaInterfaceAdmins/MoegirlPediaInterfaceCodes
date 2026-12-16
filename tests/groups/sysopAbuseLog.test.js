import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/groups/zh/sysop/Group-sysop.js", import.meta.url), "utf8");
// abuseLog 目前已从默认加载流程注释掉，这里仅在测试中临时启用，以覆盖开关的持久化逻辑
const activatedSource = source.replace(/^([ \t]*)\/\/ abuseLog\(\);$/mu, "$1abuseLog();");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async ({ initialHidden = null, failSetItem = false, failGetItem = false } = {}) => {
    const { window } = new JSDOM(`
        <div class="mw-special-AbuseLog">
            <form action="/Special:%E6%BB%A5%E7%94%A8%E6%97%A5%E5%BF%97"><fieldset></fieldset></form>
            <input name="wpSearchFilter" value="0">
            <ul class="plainlinks">
                <li><a href="/Special:%E6%BB%A5%E7%94%A8%E8%BF%87%E6%BB%A4%E5%99%A8/1">1</a></li>
            </ul>
        </div>
    `, {
        url: "https://zh.moegirl.org.cn/Special:AbuseLog",
        runScripts: "outside-only",
    });
    currentWindow = window;
    const $ = jQueryFactory(window);
    const error = vi.fn();
    window.console.error = error;
    if (initialHidden !== null) {
        window.localStorage.setItem("AnnTools-abuseLog-hidden", initialHidden);
    }
    if (failSetItem) {
        window.Storage.prototype.setItem = () => {
            throw new Error("quota");
        };
    }
    if (failGetItem) {
        window.Storage.prototype.getItem = () => {
            throw new Error("blocked");
        };
    }
    Object.assign(window, {
        $,
        mw: {
            config: {
                get: (key) => ({
                    wgAction: "view",
                    wgPageName: "Special:滥用日志",
                    wgCanonicalSpecialPageName: "AbuseLog",
                })[key],
            },
            loader: {
                addStyleTag: vi.fn(),
            },
        },
    });
    await window.eval(activatedSource);
    return {
        window,
        $,
        button: window.document.querySelector('form[action="/Special:%E6%BB%A5%E7%94%A8%E6%97%A5%E5%BF%97"] input[type="button"]'),
        error,
    };
};

test("滥用日志显隐开关写入本地偏好，刷新后保留用户选择", async () => {
    const { window, $, button } = await load();

    expect(button.value).toBe("隐藏");
    $(button).trigger("click");
    expect(window.localStorage.getItem("AnnTools-abuseLog-hidden")).toBe("true");
    expect(window.document.body.classList.contains("AbuseFilterHidden")).toBe(true);
    expect(button.value).toBe("显示");

    $(button).trigger("click");
    expect(window.localStorage.getItem("AnnTools-abuseLog-hidden")).toBe("false");
    expect(window.document.body.classList.contains("AbuseFilterHidden")).toBe(false);
    expect(button.value).toBe("隐藏");
});

test("初始化时恢复隐藏状态", async () => {
    const { window, button } = await load({ initialHidden: "true" });

    expect(window.document.body.classList.contains("AbuseFilterHidden")).toBe(true);
    expect(button.value).toBe("显示");
});

test("本地存储写入失败时仍完成显隐切换", async () => {
    const { window, $, button, error } = await load({ failSetItem: true });

    $(button).trigger("click");

    expect(window.document.body.classList.contains("AbuseFilterHidden")).toBe(true);
    expect(button.value).toBe("显示");
    expect(window.localStorage.getItem("AnnTools-abuseLog-hidden")).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
});

test("本地存储读取失败时仍初始化开关并保持默认显示", async () => {
    const { window, button, error } = await load({ failGetItem: true });

    expect(button).not.toBeNull();
    expect(button.value).toBe("隐藏");
    expect(window.document.body.classList.contains("AbuseFilterHidden")).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
});
