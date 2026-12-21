import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test } from "vitest";
import { parse } from "yaml";

const source = await readFile(new URL("../../src/gadgets/vector-topbar/Gadget-vector-topbar.js", import.meta.url), "utf8");

const setup = () => {
    const { window } = new JSDOM(`
        <div id="p-personal"><ul><li id="pt-mycontris"></li></ul></div>
        <div id="p-personal-sticky-header"><ul><li id="pt-mycontris-sticky-header"></li></ul></div>
    `, { runScripts: "outside-only" });
    const { document } = window;
    const $ = jQueryFactory(window);
    const addPortletLink = (portlet, url, label, id, _tooltip, _accesskey, before) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        item.id = id;
        link.href = url;
        link.textContent = label;
        item.append(link);
        document.getElementById(portlet).querySelector(before).before(item);
        return item;
    };
    Object.assign(window, {
        $: (value) => typeof value === "function" ? value() : $(value),
        wgULS: (_hans, hant) => hant,
        mw: {
            util: { addPortletLink, getUrl: (title) => `/${title}` },
        },
    });
    return { window, document, run: () => window.eval(source) };
};

test.each([
    ["普通顶栏", ""],
    ["固定顶栏", "-sticky-header"],
])("Vector 2022 %s的积压工作入口位于贡献前", async (_menu, suffix) => {
    const { window, document, run } = setup();
    try {
        await run();
        const item = document.getElementById(`pt-backlog${suffix}`);
        expect(item.textContent).toBe("積壓工作");
        expect(item.querySelector("a").getAttribute("href")).toBe("/Category:积压工作");
        expect(item.nextElementSibling.id).toBe(`pt-mycontris${suffix}`);
    } finally {
        window.close();
    }
});

test("小工具定义只向 Vector 2022 且有巡查权限的用户默认加载", async () => {
    const definition = parse(await readFile(new URL("../../src/gadgets/vector-topbar/definition.yaml", import.meta.url), "utf8"));
    expect(definition).toMatchObject({ "default": true, skins: ["vector-2022"], rights: ["patrol"], _sites: ["zh", "commons"] });
    expect(definition.dependencies).toContain("skins.vector.js");
});
