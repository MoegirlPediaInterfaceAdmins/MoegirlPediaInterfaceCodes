import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/deletion/Gadget-deletion.js", import.meta.url), "utf8");

const openCategory = async (...reasons) => {
    const { window } = new JSDOM(
        '<ul id="p-cactions"></ul><div class="mw-category-generated"><div><p>页面</p><ul><li><a href="/Example">Example</a></li><li><a href="/Skipped">Skipped</a><div class="batdel-error">禁止删除</div></li></ul></div></div>',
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
    return { $, prompt, postWithToken };
};

const prepareCategory = async (...reasons) => {
    const { $, prompt, postWithToken } = await openCategory(...reasons);
    $(".batdel-select:enabled").prop("checked", true).trigger("change");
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

test("keeps disabled pages unselected and removes checkbox wrappers on cancel", async () => {
    const { $, postWithToken } = await openCategory();
    expect($(".batdel-select:enabled").attr("aria-label")).toBe("Example");
    $(".batdel-controlButton").trigger("click");
    expect($(".batdel-select:enabled:checked")).toHaveLength(1);
    expect($(".batdel-select:disabled:checked")).toHaveLength(0);
    expect($("#batdel-control .batdel-toolbar > span").text()).toContain("[1/1]");
    expect($("#batdel-control .batdel-actions > button")).toHaveLength(3);
    $("#batdel-control .batdel-actions > button").first().trigger("click");
    expect($("#batdel-control .batdel-toolbar > span").text()).toContain("[0/1]");
    $("#batdel-control button").last().trigger("click");
    expect($(".batdel-checkbox, .batdel-controlButton, #batdel-control")).toHaveLength(0);
    $("#ca-batdel").trigger("click");
    expect($(".batdel-checkbox")).toHaveLength(2);
    expect($("#batdel-control").text()).toContain("[0/1]");
    expect(postWithToken).not.toHaveBeenCalled();
});
