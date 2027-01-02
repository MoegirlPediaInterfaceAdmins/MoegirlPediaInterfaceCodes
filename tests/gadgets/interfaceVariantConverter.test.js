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
    let disabled = false;
    return {
        getValue: () => value,
        setValue: (nextValue) => {
            value = nextValue;
        },
        setDisabled: (nextDisabled) => {
            disabled = nextDisabled;
        },
        isDisabled: () => disabled,
    };
};

const successNotifications = (notifications) => notifications.filter(([, options]) => options?.type === "success");
const statusRows = (dialog) => [...dialog.confirmPanel.$element.find(".aivc-save-status li")].map((row) => row.textContent);
const tick = () => new Promise((resolve) => setImmediate(resolve));
const preparePreview = (dialog, { main = "zh-cn", dependent = "zh-hans:zh-cn" } = {}) => {
    dialog.ogText = createInput("source text");
    dialog.mainVariants = createInput(main);
    dialog.depVariants = createInput(dependent);
    dialog.noteTAParams = createInput("G1=MediaWiki");
    dialog.occCheckbox = { isSelected: () => false };
    dialog.actions = { setMode: vi.fn() };
    dialog.stackLayout = { setItem: vi.fn() };
};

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
    const parseCalls = [];
    const notifications = [];
    const reloads = [];
    const requestTimers = [];
    const snapshots = new Map();
    let dialog;
    let getError;
    const originalSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
        if (delay === 730) {
            reloads.push(callback);
            return 0;
        }
        if (delay === 30000) {
            requestTimers.push(callback);
            return 0;
        }
        return originalSetTimeout(callback, delay, ...args);
    };
    const setSnapshot = (title, snapshot) => {
        snapshots.set(title, snapshot);
    };
    const setGetError = (error) => {
        getError = error;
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
                        wgPageName: options.pageName ?? "TestPage",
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
                get = async (params) => {
                    if (params.action === "parse" && options.readSource) {
                        return { parse: { wikitext: { "*": await options.readSource(params) } } };
                    }
                    if (params.action !== "query" || params.prop !== "revisions") {
                        throw new Error(`unexpected api.get ${JSON.stringify(params)}`);
                    }
                    const title = params.titles;
                    const error = typeof getError === "function" ? getError(title, params) : getError;
                    if (error) {
                        return Promise.reject(error);
                    }
                    const snapshot = getSnapshot(title);
                    getCalls.push(title);
                    const page = snapshot.exists
                        ? { title, pageid: 1, revisions: [{ revid: snapshot.revid, slots: { main: { content: snapshot.content } } }] }
                        : { title, missing: true };
                    return Promise.resolve({ query: { pages: [page] } });
                };
                post = async (params) => {
                    if (params.action !== "parse") {
                        throw new Error(`unexpected api.post ${JSON.stringify(params)}`);
                    }
                    parseCalls.push(params);
                    await options.onParse?.(params, { getSnapshot, setSnapshot });
                    const converted = options.convert ? options.convert(params) : `converted-${params.uselang}`;
                    return {
                        parse: {
                            text: { "*": $("<div>").append($("<pre>").attr("id", "converted").text(converted))[0].outerHTML },
                        },
                    };
                };
            },
            util: {
                addPortletLink: () => $("<a>")[0],
            },
            notify: (...args) => {
                notifications.push(args);
            },
        },
        OpenCC: options.openCC,
        OO: {
            ui: {
                ProcessDialog: class {},
                Process: class {
                    constructor(promise) {
                        this.result = Promise.resolve(promise);
                    }
                },
                MultilineTextInputWidget: class {
                    constructor(config = {}) {
                        this.value = config.value;
                        this.$element = $("<div>");
                    }
                    getValue() {
                        return this.value;
                    }
                    setValue(nextValue) {
                        this.value = nextValue;
                    }
                    setDisabled(nextDisabled) {
                        this.disabled = nextDisabled;
                    }
                    isDisabled() {
                        return Boolean(this.disabled);
                    }
                    connect() {
                        return this;
                    }
                },
                FieldLayout: class {
                    constructor(widget) {
                        this.widget = widget;
                        this.$element = $("<div>");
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
        parseCalls,
        notifications,
        reloads,
        requestTimers,
        navigationErrors,
        getSnapshot,
        setSnapshot,
        setGetError,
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
    expect(successNotifications(notifications)[0]?.[0]).toContain("保存成功");
    expect(dialog.updateSize).toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存成功",
        "TestPage/zh-tw：保存成功",
        "TestPage/zh-hans：保存成功",
    ]);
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
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（服务器拒绝）",
        "TestPage/zh-tw：保存成功",
        "TestPage/zh-hans：保存成功",
    ]);

    shouldFail = false;
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(4);
    expect(calls.slice(3).map(({ title }) => title)).toEqual(["TestPage/zh-cn"]);
    expect(calls[3].baserevid).toBe(100);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(successNotifications(notifications)).toHaveLength(1);
    expect(successNotifications(notifications)[0]?.[0]).toContain("保存成功");
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存成功",
        "TestPage/zh-tw：保存成功",
        "TestPage/zh-hans：保存成功",
    ]);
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

test("同一页面对应不同源文本时报告冲突，不静默丢弃依赖目标", async () => {
    const { dialog, calls } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn", "zh-tw"],
            dependent: {
                "zh-cn": "zh-tw",
            },
        },
    });

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-tw"]);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（同一页面对应多个不同内容的变体，请先统一内容后再保存）",
        "TestPage/zh-tw：保存成功",
    ]);
});

test("已保存目标后来出现同页内容冲突时，重试不会跳过冲突检查或误报全部成功", async () => {
    let shouldFail = true;
    const { dialog, calls, notifications, reloads } = await load(({ title }) => {
        if (shouldFail && title === "TestPage/zh-tw") {
            return Promise.reject(new Error("服务器拒绝"));
        }
        return Promise.resolve({ edit: { result: "Success", newrevid: 200 } });
    }, {
        config: {
            main: ["zh-cn", "zh-tw"],
            dependent: {
                "zh-cn": "zh-tw",
            },
        },
    });
    dialog.textInputs = {};
    Reflect.set(dialog.textInputs, "zh-cn", createInput("same text"));
    Reflect.set(dialog.textInputs, "zh-tw", createInput("same text"));

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-cn", "TestPage/zh-tw"]);
    expect(dialog.close).not.toHaveBeenCalled();

    shouldFail = false;
    dialog.textInputs["zh-tw"].setValue("changed text");
    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual([
        "TestPage/zh-cn",
        "TestPage/zh-tw",
        "TestPage/zh-tw",
    ]);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(successNotifications(notifications)).toHaveLength(0);
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（同一页面对应多个不同内容的变体，请先统一内容后再保存）",
        "TestPage/zh-tw：保存成功",
    ]);
});

test("保存期间禁用文本输入框，失败后恢复可编辑状态", async () => {
    const deferred = Promise.withResolvers();
    const { dialog } = await load(() => deferred.promise, {
        config: {
            main: ["zh-cn"],
            dependent: {},
        },
    });

    const action = dialog.getActionProcess("submit").result;
    expect(dialog.textInputs["zh-cn"].isDisabled()).toBe(true);

    deferred.reject(new Error("网络错误"));
    await action;

    expect(dialog.textInputs["zh-cn"].isDisabled()).toBe(false);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual(["TestPage/zh-cn：保存失败（网络错误）"]);
});

test("首次读取目标页版本失败后，重试不会自动采用新快照覆盖", async () => {
    const { dialog, calls, setGetError, setSnapshot } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn"],
            dependent: {},
        },
    });

    setGetError(new Error("读取失败"));
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(0);
    expect(statusRows(dialog)).toEqual(["TestPage/zh-cn：保存失败（读取失败）"]);

    setGetError(undefined);
    setSnapshot("TestPage/zh-cn", {
        exists: true,
        revid: 999,
        content: "其他编辑者的文本",
    });
    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(0);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（此前无法读取目标页版本，请返回重新生成后再保存）",
    ]);

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(0);
    expect(dialog.close).not.toHaveBeenCalled();
});

test("预览时捕获目标页修订，确认前被其他编辑者修改时报告冲突", async () => {
    const { dialog, calls, setSnapshot } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn"],
            dependent: { "zh-hans": "zh-cn" },
        },
    });

    preparePreview(dialog);
    await dialog.getActionProcess("continue").result;
    dialog.textInputs["zh-cn"].setValue("cn text");
    setSnapshot("TestPage/zh-cn", {
        exists: true,
        revid: 999,
        content: "其他编辑者的文本",
    });
    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-hans"]);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（目标页面已被其他编辑者修改，请返回重新生成）",
        "TestPage/zh-hans：保存成功",
    ]);
});

test("预览在转换开始前捕获目标页基线，转换期间的外部编辑不会被覆盖", async () => {
    const { dialog, calls, parseCalls } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn"],
            dependent: { "zh-hans": "zh-cn" },
        },
        onParse: (params, { setSnapshot }) => {
            if (params.uselang === "zh-cn") {
                setSnapshot("TestPage/zh-cn", {
                    exists: true,
                    revid: 999,
                    content: "转换期间的编辑",
                });
            }
        },
    });

    preparePreview(dialog);
    await dialog.getActionProcess("continue").result;
    expect(parseCalls).toHaveLength(1);
    dialog.textInputs["zh-cn"].setValue("cn text");

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-hans"]);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（目标页面已被其他编辑者修改，请返回重新生成）",
        "TestPage/zh-hans：保存成功",
    ]);
});

test("预览时单个目标页读取失败不会阻断其他目标保存", async () => {
    const { dialog, calls, setGetError } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn"],
            dependent: { "zh-hans": "zh-cn" },
        },
    });

    setGetError((title) => title === "TestPage/zh-cn" ? new Error("读取失败") : undefined);
    preparePreview(dialog);
    await dialog.getActionProcess("continue").result;
    expect(dialog.confirmPanel.$element.text()).toContain("请确认以下转换是否正确");
    setGetError(undefined);
    dialog.textInputs["zh-cn"].setValue("cn text");

    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-hans"]);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（此前无法读取目标页版本，请返回重新生成后再保存）",
        "TestPage/zh-hans：保存成功",
    ]);

    await dialog.getActionProcess("continue").result;
    dialog.textInputs["zh-cn"].setValue("cn text");
    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-hans", "TestPage/zh-cn"]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存成功",
        "TestPage/zh-hans：保存成功",
    ]);
});

test("标题规范化后相同的不同源文本会报告冲突", async () => {
    const { dialog, calls } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["foo_bar", "foo bar"],
            dependent: {},
        },
    });
    dialog.textInputs = {};
    Reflect.set(dialog.textInputs, "foo_bar", createInput("a"));
    Reflect.set(dialog.textInputs, "foo bar", createInput("b"));

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(0);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual([
        "TestPage/foo_bar：保存失败（同一页面对应多个不同内容的变体，请先统一内容后再保存）",
    ]);
});

test("已有基线时临时读取失败不会丢失基线，后续重试可继续", async () => {
    const { dialog, calls, setGetError } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: ["zh-cn"],
            dependent: { "zh-hans": "zh-cn" },
        },
    });
    preparePreview(dialog);
    await dialog.getActionProcess("continue").result;
    dialog.textInputs["zh-cn"].setValue("cn text");
    setGetError(new Error("读取失败"));

    await dialog.getActionProcess("submit").result;

    expect(calls).toHaveLength(0);
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存失败（读取失败）",
        "TestPage/zh-hans：保存失败（读取失败）",
    ]);

    setGetError(undefined);
    await dialog.getActionProcess("submit").result;

    expect(calls.map(({ title }) => title)).toEqual(["TestPage/zh-cn", "TestPage/zh-hans"]);
    expect(dialog.close).toHaveBeenCalledWith({ action: "submit" });
    expect(statusRows(dialog)).toEqual([
        "TestPage/zh-cn：保存成功",
        "TestPage/zh-hans：保存成功",
    ]);
});

test("目标列表为空时拒绝保存并报告失败", async () => {
    const { dialog, notifications, reloads } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        config: {
            main: [],
            dependent: {},
        },
    });

    await expect(dialog.getActionProcess("submit").result).rejects.toThrow("没有可保存的目标页面");
    expect(dialog.close).not.toHaveBeenCalled();
    expect(reloads).toHaveLength(0);
    expect(successNotifications(notifications)).toHaveLength(0);
});

test("API 请求长时间无响应时超时失败并恢复输入框", async () => {
    const { dialog, calls, requestTimers } = await load(() => new Promise(() => {}), {
        config: {
            main: ["zh-cn"],
            dependent: {},
        },
    });

    const action = dialog.getActionProcess("submit").result;
    for (let i = 0; i < 20 && calls.length === 0; i++) {
        await tick();
    }
    expect(calls).toHaveLength(1);
    expect(dialog.textInputs["zh-cn"].isDisabled()).toBe(true);
    expect(requestTimers.length).toBeGreaterThan(0);
    for (const runTimeout of requestTimers) {
        runTimeout();
    }

    await action;

    expect(dialog.textInputs["zh-cn"].isDisabled()).toBe(false);
    expect(dialog.close).not.toHaveBeenCalled();
    expect(statusRows(dialog)).toEqual(["TestPage/zh-cn：保存失败（请求超时）"]);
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

const convertSource = ({ text }) => text.split('<pre id="converted">-{}-')[1].split("</pre>")[0].replaceAll("用户", "用戶").replaceAll("标识", "標識");

test("Gadget 的 doc 不经繁简转换，名称、说明及其他模板参数仍转换", async () => {
    const { dialog, parseCalls, calls } = await load(() => Promise.resolve({ edit: { result: "Success", newrevid: 200 } }), {
        pageName: "MediaWiki:Gadget-example/zh-cn",
        config: { main: ["zh-tw"], dependent: { "zh-hant": "zh-tw" }, useOpenCC: true },
        convert: convertSource,
        openCC: { Converter: () => (text) => text.replaceAll("缓存", "快取") },
    });
    dialog.config.dependentInv = { "zh-tw": ["zh-tw", "zh-hant"] };
    dialog.config.noteTAStr = "G1=MediaWiki";
    const input = "{{Gadget|用户标识|用户标识{{color|red|缓存}}|doc=Help:用户标识#缓存/名稱空間|remind=缓存}}";
    await dialog.getVariants(input);
    expect(parseCalls[0].text).not.toContain("Help:用户标识#缓存/名稱空間");
    expect(dialog.textInputs["zh-tw"].getValue()).toBe("{{Gadget|用戶標識|用戶標識{{color|red|快取}}|doc=Help:用户标识#缓存/名稱空間|remind=快取}}");
    await dialog.getActionProcess("submit").result;
    expect(calls.map(({ text }) => text)).toEqual(Array(2).fill(dialog.textInputs["zh-tw"].getValue()));
});

test.each([
    ["{{Gadget|用户标识|[[Help:用户标识|用户标识]]|doc=Help:用户标识}}", "{{Gadget|用戶標識|[[Help:用户标识|用戶標識]]|doc=Help:用户标识}}"],
    ["{{Other|doc=用户标识}}", "{{Other|doc=用戶標識}}"],
])("保持原有链接转换及其他模板的 doc 行为：%s", async (input, expected) => {
    const { dialog } = await load(vi.fn(), {
        config: { main: ["zh-tw"], useOpenCC: false },
        convert: convertSource,
    });
    await dialog.getVariants(input);
    expect(dialog.textInputs["zh-tw"].getValue()).toBe(expected);
});

test.each([
    ["MediaWiki:Gadget-example/zh-tw", "{{Gadget|用戶標識|doc=Help:用户标识}}", true],
    ["MediaWiki:Gadget-example/zh-cn", "{{Gadget|用戶標識|doc=Help:用戶標識}}", false],
    ["MediaWiki:Other/zh-tw", "{{Gadget|用戶標識|doc=Help:用戶標識}}", false],
])("默认源 %s 优先采用大陆简体文档链接", async (pageName, expected, readsCanonical) => {
    const readSource = vi.fn(({ page }) => page ? "{{Gadget|用户标识|doc=Help:用户标识}}" : "{{Gadget|用戶標識|doc=Help:用戶標識}}");
    const { dialog } = await load(vi.fn(), { pageName, readSource, config: { autoPopulate: true } });
    expect(dialog.prepopContent).toBe(expected);
    expect(readSource.mock.calls.map(([params]) => params.page)).toEqual(readsCanonical ? [undefined, "MediaWiki:Gadget-example/zh-cn"] : [undefined]);
});

test("大陆简体描述缺失时保留当前 doc", async () => {
    const input = "{{Gadget|用戶標識|doc=Help:用戶標識}}";
    const { dialog } = await load(vi.fn(), {
        pageName: "MediaWiki:Gadget-example/zh-tw",
        config: { autoPopulate: true },
        readSource: ({ page }) => {
            if (page) {
                throw new Error("missingtitle");
            }
            return input;
        },
    });
    expect(dialog.prepopContent).toBe(input);
});
