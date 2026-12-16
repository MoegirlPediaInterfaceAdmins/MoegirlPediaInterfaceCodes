import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM, VirtualConsole } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/interfaceVariantConverter/Gadget-interfaceVariantConverter.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const createInput = (initialValue) => {
    let value = initialValue;
    return {
        getValue: () => value,
        setValue: (nextValue) => {
            value = nextValue;
        },
    };
};

const successNotifications = (notifications) => notifications.filter(([, options]) => options?.type === "success");

const expectReloadAttempt = (reloads, navigationErrors) => {
    expect(reloads).toHaveLength(1);
    const before = navigationErrors.length;
    reloads[0]();
    expect(navigationErrors.slice(before).some((message) => message.includes("navigation"))).toBe(true);
};

const load = async (onEdit, options = {}) => {
    const virtualConsole = new VirtualConsole();
    const navigationErrors = [];
    virtualConsole.on("jsdomError", (error) => navigationErrors.push(error.message));
    const { window } = new JSDOM("", {
        url: "https://zh.moegirl.org.cn/",
        runScripts: "outside-only",
        virtualConsole,
    });
    currentWindow = window;
    const $ = jQueryFactory(window);
    const calls = [];
    const getCalls = [];
    const notifications = [];
    const reloads = [];
    const snapshots = new Map();
    let dialog;
    const originalSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
        if (delay === 730) {
            reloads.push(callback);
            return 0;
        }
        return originalSetTimeout(callback, delay, ...args);
    };
    const setSnapshot = (title, snapshot) => {
        snapshots.set(title, snapshot);
    };
    const getSnapshot = (title) => {
        if (!snapshots.has(title)) {
            snapshots.set(title, { exists: true, revid: 100 + snapshots.size, content: `old ${title}` });
        }
        return snapshots.get(title);
    };
    for (const [title, snapshot] of Object.entries(options.snapshots ?? {})) {
        setSnapshot(title, snapshot);
    }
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
                postWithToken = async (_token, params) => {
                    calls.push(params);
                    const response = await onEdit(params);
                    if (response?.edit?.result === "Success") {
                        const previous = getSnapshot(params.title);
                        const newrevid = Number.isSafeInteger(response.edit.newrevid)
                            ? response.edit.newrevid
                            : previous.exists
                                ? previous.revid + 1
                                : 1;
                        setSnapshot(params.title, { exists: true, revid: newrevid, content: params.text });
                    }
                    return response;
                };
                get = (params) => {
                    if (params.action !== "query" || params.prop !== "revisions") {
                        throw new Error(`unexpected api.get ${JSON.stringify(params)}`);
                    }
                    const title = params.titles;
                    const snapshot = getSnapshot(title);
                    getCalls.push(title);
                    const page = snapshot.exists
                        ? { title, pageid: 1, revisions: [{ revid: snapshot.revid, slots: { main: { content: snapshot.content } } }] }
                        : { title, missing: true };
                    return Promise.resolve({ query: { pages: [page] } });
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
        ...options.config,
    });
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    dialog.close = vi.fn();
    dialog.updateSize = vi.fn();
    dialog.confirmPanel = { $element: $("<div>").appendTo(window.document.body) };
    dialog.textInputs = {
        "zh-cn": createInput("cn text"),
        "zh-tw": createInput("tw text"),
    };
    return {
        window,
        dialog,
        calls,
        getCalls,
        notifications,
        reloads,
        navigationErrors,
        getSnapshot,
        setSnapshot,
    };
};

test("保存时逐页报告结果，全部成功后才提示并刷新", async () => {
    const { dialog, calls, notifications, reloads, navigationErrors } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }));

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual([
        "TestPage/zh-cn",
        "TestPage/zh-tw",
        "TestPage/zh-hans",
    ]);
    expect(calls.map(({ text }) => text)).toEqual(["cn text", "tw text", "cn text"]);
    expect(calls.map(({ baserevid }) => baserevid)).toEqual([100, 101, 102]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(successNotifications(notifications)).toHaveLength(1);
    expect(dialog.updateSize).toHaveBeenCalled();
    const statusText = dialog.confirmPanel.$element.text();
    expect(statusText).toContain("TestPage/zh-cn");
    expect(statusText).toContain("TestPage/zh-tw");
    expect(statusText).toContain("TestPage/zh-hans");
    expect(statusText).toContain("保存成功");
    expectReloadAttempt(reloads, navigationErrors);
});

test("部分失败时保留输入和窗口，重试只提交失败项", async () => {
    let shouldFail = true;
    const { dialog, calls, notifications, reloads, navigationErrors } = await load(({ title }) => {
        if (shouldFail && title === "TestPage/zh-cn") {
            return Promise.reject(new Error("服务器拒绝"));
        }
        return Promise.resolve({ edit: { result: "Success", newrevid: 200 } });
    });

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(3);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(successNotifications(notifications)).toHaveLength(0);
    expect(dialog.textInputs["zh-cn"].getValue()).toBe("cn text");
    expect(dialog.textInputs["zh-tw"].getValue()).toBe("tw text");
    const failedStatusText = dialog.confirmPanel.$element.text();
    expect(failedStatusText).toContain("TestPage/zh-cn");
    expect(failedStatusText).toContain("保存失败");
    expect(failedStatusText).toContain("服务器拒绝");
    expect(failedStatusText).toContain("TestPage/zh-tw");

    shouldFail = false;
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(4);
    expect(calls.slice(3).map(({ title }) => title)).toEqual(["TestPage/zh-cn"]);
    expect(calls[3].baserevid).toBe(100);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(successNotifications(notifications)).toHaveLength(1);
    expect(dialog.confirmPanel.$element.text()).not.toContain("保存失败");
    expectReloadAttempt(reloads, navigationErrors);
});

test("部分保存后修改已成功目标的文本，重试会一并提交该目标", async () => {
    let shouldFail = true;
    const { dialog, calls } = await load(({ title }) => {
        if (shouldFail && title === "TestPage/zh-cn") {
            return Promise.reject(new Error("服务器拒绝"));
        }
        return Promise.resolve({ edit: { result: "Success", newrevid: 200 } });
    });

    await dialog.getActionProcess("submit").result;
    expect(calls).toHaveLength(3);

    shouldFail = false;
    dialog.textInputs["zh-tw"].setValue("tw text updated");
    await dialog.getActionProcess("submit").result;

    expect(calls.slice(3).map(({ title, text }) => ({ title, text }))).toEqual([
        { title: "TestPage/zh-cn", text: "cn text" },
        { title: "TestPage/zh-tw", text: "tw text updated" },
    ]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
});

test.each([
    ["缺少 result", {}],
    ["result 不是 Success", { result: "Failure", info: "被过滤器阻止" }],
])("编辑响应%s时按失败处理，不关闭窗口或刷新", async (_, editResult) => {
    const { dialog, calls, notifications, reloads } = await load(() => Promise.resolve({ edit: editResult }), {
        config: {
            main: ["zh-cn"],
            dependent: {},
        },
    });

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(1);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(successNotifications(notifications)).toHaveLength(0);
    expect(dialog.confirmPanel.$element.text()).toContain("保存失败");
});

test("重试前目标页被其他编辑者修改时不覆盖并报告失败", async () => {
    const { dialog, calls, setSnapshot } = await load(() => Promise.reject(new Error("网络错误")), {
        config: {
            main: ["zh-cn"],
            dependent: {},
        },
    });

    await dialog.getActionProcess("submit").result;
    expect(calls).toHaveLength(1);
    expect(dialog.close).not.toHaveBeenCalled();

    setSnapshot("TestPage/zh-cn", {
        exists: true,
        revid: 999,
        content: "其他编辑者的文本",
    });
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(1);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(dialog.confirmPanel.$element.text()).toContain("已被其他编辑者修改");
});

test("首次编辑结果未知但目标页已是目标文本时，重试直接视为成功", async () => {
    const { dialog, calls, notifications, reloads, navigationErrors, setSnapshot } = await load((params) => {
        setSnapshot(params.title, {
            exists: true,
            revid: 200,
            content: params.text,
        });
        return Promise.reject(new Error("网络中断"));
    }, {
        config: {
            main: ["zh-cn"],
            dependent: {},
        },
    });

    await dialog.getActionProcess("submit").result;
    expect(calls).toHaveLength(1);
    expect(dialog.close).not.toHaveBeenCalled();

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(1);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(successNotifications(notifications)).toHaveLength(1);
    expectReloadAttempt(reloads, navigationErrors);
});

test("主变体与依赖变体解析到同一页面时只提交一次", async () => {
    const { dialog, calls } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn"],
            dependent: {
                "zh-cn": "zh-cn",
            },
        },
    });

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-cn"]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
});

test("全部失败时同样不关闭窗口，重试会重新提交全部目标页", async () => {
    let shouldFail = true;
    const { dialog, calls, notifications, reloads, navigationErrors } = await load(() => {
        if (shouldFail) {
            return Promise.reject(new Error("网络错误"));
        }
        return Promise.resolve({ edit: { result: "Success", newrevid: 200 } });
    });

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(3);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(dialog.confirmPanel.$element.text()).toContain("保存失败");

    shouldFail = false;
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(6);
    expect(calls.slice(3).map(({ title }) => title)).toEqual([
        "TestPage/zh-cn",
        "TestPage/zh-tw",
        "TestPage/zh-hans",
    ]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(successNotifications(notifications)).toHaveLength(1);
    expectReloadAttempt(reloads, navigationErrors);
});
