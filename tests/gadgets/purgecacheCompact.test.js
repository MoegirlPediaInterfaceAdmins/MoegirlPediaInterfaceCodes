import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

test("keeps a named keyboard button in the MoeSkin header and reflects request state", async () => {
    const { window } = new JSDOM(
        '<div id="moe-article-header-top"><div class="right-block flex"></div></div>'
        + '<div id="mobile-page-actions"><div class="mobile-edit-button"></div></div>',
        { runScripts: "outside-only" },
    );
    const $ = jQueryFactory(window);
    let rejectRequest;
    const post = vi.fn(() => new Promise((resolve, reject) => {
        rejectRequest = reject;
    }));
    Object.assign(window, {
        $,
        wgULS: (first) => first,
        mw: {
            config: { get: (key) => ({ skin: "moeskin", wgIsArticle: true, wgPageName: "Test" })[key] },
            Api: class {
                post = post;
            },
        },
    });
    const source = await readFile(new URL("../../src/gadgets/Purgecache/Gadget-Purgecache.js", import.meta.url), "utf8");
    window.eval(source);
    await new Promise((resolve) => $(resolve));

    const header = window.document.querySelector("#p-purge-cache button");
    expect(header.type).toBe("button");
    expect(header.textContent).toBe("清除页面缓存");
    expect(header.title).toBe("清除页面缓存");
    expect($("#mobile-page-actions .n-button").text()).toBe("清除缓存");
    header.click();
    header.click();
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith({ action: "purge", format: "json", forcelinkupdate: true, titles: "Test" });
    expect(header.getAttribute("aria-busy")).toBe("true");

    rejectRequest(new Error("offline"));
    await vi.waitFor(() => expect(header.dataset.purgeState).toBe("error"));
    expect(header.getAttribute("aria-busy")).toBe("false");
    expect(header.title).toBe("清除缓存失败，点击可重试");
    expect($("#mobile-page-actions .n-button").text()).toBe("清除缓存");
    window.close();
});
