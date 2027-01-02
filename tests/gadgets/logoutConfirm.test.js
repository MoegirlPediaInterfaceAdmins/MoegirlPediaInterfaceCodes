import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/Logout-confirm/Gadget-Logout-confirm.js", import.meta.url), "utf8");

const setup = (html) => {
    const { window } = new JSDOM(html, {
        url: "https://mzh.moegirl.org.cn/Test",
        runScripts: "outside-only",
    });
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    window.$ = $;
    const loadGadget = async () => {
        window.eval(source);
        await new Promise((resolve) => $(resolve));
    };
    const click = (selector) => $(selector)[0].dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));
    return { $, loadGadget, click };
};

test.each(["before", "after"])("blocks direct logout when MediaWiki binds %s the gadget and allows native navigation", async (order) => {
    const { $, loadGadget, click } = setup('<li id="pt-logout"><a data-mw="interface" href="/Special:UserLogout?returnto=Main"><span>退出</span></a></li>');
    const link = $("#pt-logout a");
    const logout = vi.fn((event) => event.preventDefault());
    if (order === "before") {
        link.on("click", logout);
    }
    await loadGadget();
    if (order === "after") {
        link.on("click", logout);
    }

    expect(click("#pt-logout span")).toBe(true);
    expect(logout).not.toHaveBeenCalled();
    expect(link.attr("href")).toBe("/Special:UserLogout?returnto=Main");
});

test("leaves ordinary logout links and the native confirmation form untouched without a menu link", async () => {
    const form = '<form action="/Special:UserLogout" method="post"><button type="submit">提交</button></form>';
    const { $, loadGadget, click } = setup(`<div id="mw-content-text"><a href="/Special:UserLogout">退出</a>${form}</div>`);
    const handler = vi.fn();
    $("a").on("click", handler);
    await loadGadget();

    expect(click("a")).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    expect($("#mw-content-text form")[0].outerHTML).toBe(form);
});
