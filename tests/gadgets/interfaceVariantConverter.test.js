import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/interfaceVariantConverter/Gadget-interfaceVariantConverter.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async (onEdit) => {
    const { window } = new JSDOM("", { url: "https://zh.moegirl.org.cn/", runScripts: "outside-only" });
    currentWindow = window;
    const $ = jQueryFactory(window);
    const calls = [];
    const notifications = [];
    const reloads = [];
    let dialog;
    const originalSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
        if (delay === 730) {
            reloads.push(callback);
            return 0;
        }
        return originalSetTimeout(callback, delay, ...args);
    };
    Object.assign(window, {
        $,
        wgULS: (hans, hant) => hans ?? hant ?? "",
        mw: {
            config: {
                get: (keys) => {
                    const values = {
                        wgPageName: "TestPage",
                        wgUserName: "Tester",
                        wgArticleId: 1,
                    };
                    return Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, values[key]])) : values[keys];
                },
            },
            Api: class {
                postWithToken = (_token, params) => {
                    calls.push(params);
                    return onEdit(params);
                };
            },
            util: {
                addPortletLink: () => $("<a>")[0],
            },
            notify: (...args) => {
                notifications.push(args);
            },
        },
        OO: {
            ui: {
                ProcessDialog: class {},
                Process: class {
                    constructor(promise) {
                        this.result = Promise.resolve(promise);
                    }
                },
                WindowManager: class {
                    $element = $("<div>");
                    addWindows = ([instance]) => {
                        dialog = instance;
                    };
                },
                Error: class extends Error {},
            },
        },
    });
    Reflect.set(window, "lr_aivc", {
        autoPopulate: false,
        main: ["zh-cn", "zh-tw"],
        dependent: {
            "zh-hans": "zh-cn",
        },
    });
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    dialog.close = vi.fn();
    dialog.confirmPanel = { $element: $("<div>").appendTo(window.document.body) };
    dialog.textInputs = {
        "zh-cn": { getValue: () => "cn text" },
        "zh-tw": { getValue: () => "tw text" },
    };
    return { window, dialog, calls, notifications, reloads };
};

test("保存时逐页报告结果，全部成功后才提示并刷新", async () => {
    const { dialog, calls, notifications, reloads } = await load(() => Promise.resolve({ edit: { result: "Success" } }));

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual([
        "TestPage/zh-cn",
        "TestPage/zh-tw",
        "TestPage/zh-hans",
    ]);
    expect(calls.map(({ text }) => text)).toEqual(["cn text", "tw text", "cn text"]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(notifications.some(([message, options]) => options?.type === "success" && message.includes("保存成功"))).toBe(true);
    expect(reloads).toHaveLength(1);
    const statusText = dialog.confirmPanel.$element.text();
    expect(statusText).toContain("TestPage/zh-cn");
    expect(statusText).toContain("TestPage/zh-tw");
    expect(statusText).toContain("TestPage/zh-hans");
    expect(statusText).toContain("保存成功");
});

test("部分失败时保留输入和窗口，重试只提交失败项", async () => {
    let shouldFail = true;
    const { dialog, calls, notifications, reloads } = await load(({ title }) => {
        if (shouldFail && title === "TestPage/zh-cn") {
            return Promise.reject(new Error("服务器拒绝"));
        }
        return Promise.resolve({ edit: { result: "Success" } });
    });

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(3);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(notifications.some(([message, options]) => options?.type === "success" && message.includes("保存成功"))).toBe(false);
    expect(dialog.textInputs["zh-cn"].getValue()).toBe("cn text");
    const failedStatusText = dialog.confirmPanel.$element.text();
    expect(failedStatusText).toContain("TestPage/zh-cn");
    expect(failedStatusText).toContain("保存失败");
    expect(failedStatusText).toContain("服务器拒绝");
    expect(failedStatusText).toContain("TestPage/zh-tw");

    shouldFail = false;
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(4);
    expect(calls[3].title).toBe("TestPage/zh-cn");
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(reloads).toHaveLength(1);
    expect(notifications.some(([message, options]) => options?.type === "success" && message.includes("保存成功"))).toBe(true);
    expect(dialog.confirmPanel.$element.text()).not.toContain("保存失败");
});

test("全部失败时同样不关闭窗口，重试会重新提交全部目标页", async () => {
    let shouldFail = true;
    const { dialog, calls, reloads } = await load(() => {
        if (shouldFail) {
            return Promise.reject(new Error("网络错误"));
        }
        return Promise.resolve({ edit: { result: "Success" } });
    });

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(3);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(dialog.confirmPanel.$element.text()).toContain("保存失败");

    shouldFail = false;
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(6);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(reloads).toHaveLength(1);
});
