import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/allmessageFilter/Gadget-allmessageFilter.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async (pageSize = "50") => {
    const window = new JSDOM(`
        <div class="mw-htmlform-ooui-wrapper"></div>
        <form id="mw-allmessages-form"></form>
        <input id="mw-table_pager_limit_label" value="${pageSize}">
        <div class="TablePager_nav"><table><tr></tr></table></div>
        <table id="mw-allmessagestable"><thead><tr><td></td></tr></thead><tbody></tbody></table>
    `, { url: "https://zh.moegirl.org.cn/Special:消息", runScripts: "outside-only" }).window;
    currentWindow = window;
    window.$ = jQueryFactory(window);
    window.console.error = vi.fn();
    const pending = [];
    window.mw = {
        config: {
            get: (key) => ({
                wgNamespaceNumber: -1,
                wgCanonicalSpecialPageName: "Allmessages",
                wgScriptPath: "",
                wgUserName: "Tester",
            })[key],
        },
        util: { addCSS: vi.fn() },
        Api: class {
            post = (params) => new Promise((resolve, reject) => {
                pending.push({ params, resolve, reject });
            });
        },
    };
    window.eval(source);
    await vi.waitFor(() => expect(window.document.querySelector("#mw-allmessages-filter")).not.toBeNull());
    const submit = () => {
        window.document.querySelector("button").click();
    };
    return { window, pending, submit };
};

const search = async ({ window, pending, submit }, value, expectedCount) => {
    window.document.querySelector("#mw-allmessages-filter").value = value;
    submit();
    await vi.waitFor(() => expect(pending).toHaveLength(expectedCount));
    return pending.at(-1);
};

const rows = (window) => [...window.document.querySelectorAll("#mw-allmessagestable tbody tr")].map((row) => row.querySelector(".am_title").textContent);

test("消息过滤按字面匹配、用文本节点高亮全部匹配且不解析 HTML", async () => {
    const context = await load();
    const request = await search(context, "a.b", 1);
    request.resolve({
        query: {
            allmessages: [
                { name: "A.B A.B", "*": "one" },
                { name: "AxB", "*": "two" },
                { name: "A<img src=x onerror=alert(1)>B", "*": "three" },
            ],
        },
    });
    await vi.waitFor(() => expect(rows(context.window)).toEqual(["A.B A.B", "AxB", "A<img src=x onerror=alert(1)>B"]));
    const anchors = [...context.window.document.querySelectorAll("#mw-allmessagestable tbody tr .am_title a")];
    expect(anchors[0].querySelectorAll("span")).toHaveLength(2);
    expect(anchors[0].textContent).toBe("A.B A.B");
    expect(anchors[1].querySelectorAll("span")).toHaveLength(0);
    expect(anchors[2].querySelectorAll("img")).toHaveLength(0);

    const htmlRequest = await search(context, "<img", 2);
    htmlRequest.resolve({
        query: {
            allmessages: [{ name: "X<img src=x>Y", "*": "html" }],
        },
    });
    await vi.waitFor(() => expect(rows(context.window)).toEqual(["X<img src=x>Y"]));
    const htmlAnchor = context.window.document.querySelector("#mw-allmessagestable tbody tr .am_title a");
    expect(htmlAnchor.querySelectorAll("img")).toHaveLength(0);
    expect(htmlAnchor.textContent).toBe("X<img src=x>Y");
});

test("旧请求的结果或错误不覆盖新的搜索状态", async () => {
    const context = await load();
    const first = await search(context, "first", 1);
    const second = await search(context, "second", 2);
    second.resolve({
        query: {
            allmessages: [{ name: "Second", "*": "new" }],
        },
    });
    await vi.waitFor(() => expect(rows(context.window)).toEqual(["Second"]));

    first.resolve({
        query: {
            allmessages: [{ name: "First", "*": "old" }],
        },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(rows(context.window)).toEqual(["Second"]);

    const third = await search(context, "third", 3);
    const fourth = await search(context, "fourth", 4);
    fourth.resolve({
        query: {
            allmessages: [{ name: "Fourth", "*": "latest" }],
        },
    });
    await vi.waitFor(() => expect(rows(context.window)).toEqual(["Fourth"]));
    third.reject(new Error("old request failed"));
    await Promise.resolve();
    await Promise.resolve();
    expect(rows(context.window)).toEqual(["Fourth"]);
    expect(context.window.document.querySelector("#mw-allmessages-filter-status")).toBeNull();
});

test("新搜索等待中或失败后，翻页仍高亮已显示结果的搜索词", async () => {
    const context = await load("1");
    const { window } = context;
    const snapshot = () => [
        ...rows(window),
        [...window.document.querySelectorAll(".am_title a span")].map((span) => span.textContent),
    ];
    const first = await search(context, "old", 1);
    first.resolve({ query: { allmessages: [{ name: "old-new-one" }, { name: "old-new-two" }] } });
    await vi.waitFor(() => expect(snapshot()).toEqual(["old-new-one", ["old"]]));

    const second = await search(context, "new", 2);
    window.document.querySelector(".TablePager_nav-next div").click();
    expect(snapshot()).toEqual(["old-new-two", ["old"]]);

    second.reject(new Error("search failed"));
    await vi.waitFor(() => expect(window.document.querySelector("#mw-allmessages-filter-status")?.textContent).toContain("发生错误"));
    window.document.querySelector(".TablePager_nav-prev div").click();
    expect(snapshot()).toEqual(["old-new-one", ["old"]]);

    const third = await search(context, "new", 3);
    third.resolve({ query: { allmessages: [{ name: "old-new-three" }] } });
    await vi.waitFor(() => expect(snapshot()).toEqual(["old-new-three", ["new"]]));
});
