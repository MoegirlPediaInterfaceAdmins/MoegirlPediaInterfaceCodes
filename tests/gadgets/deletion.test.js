import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/deletion/Gadget-deletion.js", import.meta.url), "utf8");

const prepareCategory = async (...reasons) => {
    const { window } = new JSDOM(
        '<ul id="p-cactions"></ul><div class="mw-category-generated"><div><ul><li><a href="/Example">Example</a></li></ul></div></div>',
        { url: "https://mzh.moegirl.org.cn/Category:Test", runScripts: "outside-only" },
    );
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    const prompt = vi.fn().mockResolvedValue(null);
    for (const reason of reasons) {
        prompt.mockResolvedValueOnce(reason);
    }
    const postWithToken = vi.fn().mockResolvedValue({});
    Object.assign(window, {
        $,
        wgULS: (zh) => zh,
        oouiDialog: { confirm: vi.fn().mockResolvedValue(true), prompt },
        mw: {
            config: { get: () => ({ wgIsArticle: true, wgUserGroups: ["sysop"], wgPageName: "Category:Test", wgUserName: "Tester", wgTitle: "Test" }) },
            Api: class {
                postWithToken = postWithToken;
            },
            util: {
                addPortletLink: (portlet, href, label, id) => $("<li>").attr("id", id).append($("<a>").attr("href", href).text(label)).appendTo(`#${portlet}`)[0],
            },
        },
    });
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    $("#ca-batdel").trigger("click");
    $(".batdel-select").prop("checked", true).trigger("change");
    $("#batdel-control button").filter((_, button) => button.textContent === "提交").trigger("click");
    return { prompt, postWithToken };
};

test.each(["", "  \t\n", "　"])("does not delete after an empty or whitespace-only reason followed by cancellation (%j)", async (reason) => {
    const { prompt, postWithToken } = await prepareCategory(reason, null);
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(2));
    expect(postWithToken).not.toHaveBeenCalled();
});

test("re-prompts after whitespace and submits the trimmed nonempty reason", async () => {
    const { prompt, postWithToken } = await prepareCategory(" \t", "　重复  内容 \n");
    await vi.waitFor(() => expect(postWithToken).toHaveBeenCalledOnce());
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
        action: "delete",
        title: "Example",
        reason: "批量删除【Category:Test】下的页面（重复  内容）",
    }), expect.anything());
});

test("keeps an ordinary valid reason unchanged without a second prompt", async () => {
    const { prompt, postWithToken } = await prepareCategory("测试理由");
    await vi.waitFor(() => expect(postWithToken).toHaveBeenCalledOnce());
    expect(prompt).toHaveBeenCalledOnce();
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
        action: "delete",
        title: "Example",
        reason: "批量删除【Category:Test】下的页面（测试理由）",
    }), expect.anything());
});
