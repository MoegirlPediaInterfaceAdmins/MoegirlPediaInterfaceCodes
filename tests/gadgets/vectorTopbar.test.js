import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/vector-topbar/Gadget-vector-topbar.js", import.meta.url), "utf8");

const setup = ({ skin = "vector-2022" } = {}) => {
    const { window } = new JSDOM("<div id=\"p-personal\"><ul><li id=\"pt-watchlist\"></li><li id=\"pt-mycontris\"></li></ul></div>", { runScripts: "outside-only" });
    const { document } = window;
    const $ = jQueryFactory(window);
    const handlers = new Set();
    let lastItem;
    const hook = {
        add: (fn) => {
            handlers.add(fn);
            if (lastItem) {
                fn(lastItem);
            }
        },
        remove: (fn) => handlers.delete(fn),
    };
    const addPortletLink = (_portlet, url, label, id, _tooltip, _accesskey, before) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        item.id = id;
        link.href = url;
        link.textContent = label;
        item.append(link);
        document.querySelector(before).before(item);
        lastItem = item;
        for (const fn of handlers) {
            fn(item);
        }
        return item;
    };
    const config = { skin };
    Object.assign(window, {
        $: (value) => typeof value === "function" ? value() : $(value),
        wgULS: (_hans, hant) => hant,
        mw: {
            config: { get: (key) => config[key] },
            hook: () => hook,
            util: { addPortletLink: vi.fn(addPortletLink), getUrl: (title) => `/${title}` },
        },
    });
    const addPersonalItem = () => addPortletLink("p-personal", "/分类:积压工作", "积压工作", "pt-backlog", null, null, "#pt-mycontris");
    return { window, document, addPersonalItem, run: () => window.eval(source) };
};

test("Vector 2022 的积压工作入口位于贡献前", async () => {
    const { window, document, run } = setup();
    try {
        await run();
        const item = document.querySelector("#pt-backlog");
        expect(item.textContent).toBe("積壓工作");
        expect(item.querySelector("a").getAttribute("href")).toBe("/Category:积压工作");
        expect(item.nextElementSibling.id).toBe("pt-mycontris");
    } finally {
        window.close();
    }
});

test.each([true, false])("保留个人脚本的入口且不重复，即使个人脚本先加载：%s", async (personalFirst) => {
    const { window, document, addPersonalItem, run } = setup();
    try {
        const first = personalFirst ? addPersonalItem() : null;
        await run();
        const personal = first || addPersonalItem();
        expect([...document.querySelectorAll("#pt-backlog")]).toEqual([personal]);
    } finally {
        window.close();
    }
});

test("MoeSkin 不添加菜单入口", async () => {
    const { window, document, run } = setup({ skin: "moeskin" });
    try {
        await run();
        expect(document.querySelector("#pt-backlog")).toBeNull();
    } finally {
        window.close();
    }
});
