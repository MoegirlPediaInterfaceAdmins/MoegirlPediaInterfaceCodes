import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test } from "vitest";

const source = await readFile(new URL("../../src/gadgets/Logout-confirm/Gadget-Logout-confirm.js", import.meta.url), "utf8");

const setup = async (specialPage, content = "", traditional = false) => {
    const { window } = new JSDOM(`
        <div id="pt-logout"><a href="/Special:Userlogout?logoutToken=test&returnto=Main">Logout</a></div>
        <div class="moe-user-dropdown-inner"><a id="logout" href="/Special:Userlogout?logoutToken=moetest&returnto=Main">Logout</a></div>
        <div id="mw-content-text">${content}</div>
    `, {
        url: "https://mzh.moegirl.org.cn/Test",
        runScripts: "outside-only",
    });
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    Object.assign(window, {
        $,
        wgULS: (hans, hant) => traditional ? hant : hans,
        mw: { config: { get: () => specialPage } },
    });
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    return $;
};

test("removes only the logout token from both skins' navigation links", async () => {
    const $ = await setup(false);
    for (const selector of ["#pt-logout a", "#logout"]) {
        const url = new URL($(selector)[0].href);
        expect(url.pathname).toBe("/Special:Userlogout");
        expect(url.search).toBe("?returnto=Main");
    }
});

test.each([
    [false, "如果您想退出萌娘百科账号，请", "点此退出"],
    [true, "如果您想登出萌娘百科賬號，請", "點此登出"],
])("keeps the native tokenized confirmation link and uses a Codex button (traditional=%j)", async (traditional, message, label) => {
    const $ = await setup("Userlogout", '<p>If you wish to log out <a href="/Special:Userlogout?logoutToken=confirm&amp;returnto=Main" class="mw-ui-button mw-ui-progressive">log out</a></p>', traditional);
    const link = $("#mw-content-text a");
    expect($("#mw-content-text").text()).toBe(message + label);
    expect(link[0].tagName).toBe("A");
    expect(link[0].href).toBe("https://mzh.moegirl.org.cn/Special:Userlogout?logoutToken=confirm&returnto=Main");
    expect(link.attr("target")).toBe("_self");
    expect(link.hasClass("mw-ui-button")).toBe(false);
    expect(link.hasClass("cdx-button--fake-button--enabled")).toBe(true);
});

test("leaves the logged-out and other non-confirmation pages untouched", async () => {
    const html = '<p>If you wish to log out</p><a id="mw-returnto">Return</a>';
    const $ = await setup("Userlogout", html);
    expect($("#mw-content-text").html()).toBe(html);
});

test("preserves a logout confirmation form without a tokenized link", async () => {
    const html = '<p>If you wish to log out</p><form action="/Special:Userlogout" method="post"><input type="hidden" name="logoutToken" value="confirm"><button type="submit">Log out</button></form>';
    const $ = await setup("Userlogout", html);
    expect($("#mw-content-text").html()).toBe(html);
});
