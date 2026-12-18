import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test } from "vitest";

const source = await readFile(new URL("../../src/gadgets/vector-topbar/Gadget-vector-topbar.js", import.meta.url), "utf8");

const setup = ({ skin = "vector-2022" } = {}) => {
    const { window } = new JSDOM("<div id=\"p-personal\"><ul><li id=\"pt-watchlist\"></li><li id=\"pt-mycontris\"></li></ul></div>", { runScripts: "outside-only" });
    const { document } = window;
    const $ = jQueryFactory(window);
    const addPortletLink = (_portlet, url, label, id, _tooltip, _accesskey, before) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        item.id = id;
        link.href = url;
        link.textContent = label;
        item.append(link);
        document.querySelector(before).before(item);
        return item;
    };
    const config = { skin };
    Object.assign(window, {
        $: (value) => typeof value === "function" ? value() : $(value),
        wgULS: (_hans, hant) => hant,
        mw: {
            config: { get: (key) => config[key] },
            util: { addPortletLink, getUrl: (title) => `/${title}` },
        },
    });
    return { window, document, run: () => window.eval(source) };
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

test("MoeSkin 不添加菜单入口", async () => {
    const { window, document, run } = setup({ skin: "moeskin" });
    try {
        await run();
        expect(document.querySelector("#pt-backlog")).toBeNull();
    } finally {
        window.close();
    }
});
