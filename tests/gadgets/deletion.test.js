import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/deletion/Gadget-deletion.js", import.meta.url), "utf8");

const openCategory = async ({ flaggedPages } = {}, ...reasons) => {
    const items = flaggedPages
        ? flaggedPages.map(({ title }) => `<li><a href="/${title}">${title}</a></li>`).join("")
        : '<li><a href="/Example">Example</a></li><li><a href="/Skipped">Skipped</a><div class="batdel-warning">不可批量删除</div></li>';
    const category = flaggedPages ? "即将删除的页面" : "Test";
    const { window } = new JSDOM(
        `<ul id="p-cactions"></ul><div class="mw-category-generated"><div><p>页面</p><ul>${items}</ul></div></div>`,
        { url: `https://mzh.moegirl.org.cn/Category:${category}`, runScripts: "outside-only" },
    );
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    const prompt = vi.fn().mockResolvedValue(null);
    for (const reason of reasons) {
        prompt.mockResolvedValueOnce(reason);
    }
    const postWithToken = vi.fn().mockResolvedValue({});
    const post = vi.fn()
        .mockResolvedValueOnce({ query: { allusers: [{ name: "Trusted" }] } })
        .mockResolvedValueOnce({ query: { pages: flaggedPages } })
        .mockResolvedValueOnce({ query: { pages: flaggedPages } });
    Object.assign(window, {
        $,
        wgULS: (zh) => zh,
        oouiDialog: { confirm: vi.fn().mockResolvedValue(true), prompt },
        mw: {
            config: { get: () => ({ wgIsArticle: true, wgUserGroups: ["sysop"], wgPageName: `Category:${category}`, wgUserName: "Tester", wgTitle: category }) },
            Api: class {
                postWithToken = postWithToken;
                post = post;
            },
            hook: () => ({ fire: vi.fn() }),
            util: {
                wikiUrlencode: encodeURI,
                addPortletLink: (portlet, href, label, id) => $("<li>").attr("id", id).append($("<a>").attr("href", href).text(label)).appendTo(`#${portlet}`)[0],
            },
        },
    });
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    await vi.waitFor(() => expect($("#ca-batdel").text()).toContain("批量删除本分类下页面"));
    $("#ca-batdel").trigger("click");
    return { $, prompt, postWithToken };
};

const prepareCategory = async (...reasons) => {
    const { $, prompt, postWithToken } = await openCategory({}, ...reasons);
    $(".batdel-select:enabled").prop("checked", true).trigger("change");
    $("#batdel-control button").filter((_, button) => button.textContent === "删除所选").trigger("click");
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
    expect($("#batdel-control .batdel-count").text()).toBe("已选择 1 / 1 个页面");
    expect($("#batdel-control .batdel-actions > button")).toHaveLength(2);
    $("#batdel-control .batdel-selection > button").trigger("click");
    expect($("#batdel-control .batdel-count").text()).toBe("已选择 0 / 1 个页面");
    $("#batdel-control .batdel-actions > button").first().trigger("click");
    expect($(".batdel-checkbox, .batdel-controlButton, #batdel-control")).toHaveLength(0);
    $("#ca-batdel").trigger("click");
    expect($(".batdel-checkbox")).toHaveLength(2);
    expect($("#batdel-control .batdel-count").text()).toBe("已选择 0 / 1 个页面");
    expect(postWithToken).not.toHaveBeenCalled();
});

test("distinguishes the four preflight warning reasons and skips every ineligible page", async () => {
    const flag = (user, content) => [{ user, slots: { main: { content } } }];
    const { $, prompt, postWithToken } = await openCategory({
        flaggedPages: [
            { pageid: 1, title: "Valid", revisions: flag("Trusted", "{{即将删除|测试理由|user=Trusted}}") },
            { pageid: 2, title: "MissingReason", revisions: flag("Trusted", "{{即将删除|user=Trusted}}") },
            { pageid: 3, title: "DifferentUser", revisions: flag("Other", "{{即将删除|测试理由|user=Trusted}}") },
            { pageid: 4, title: "Untrusted", revisions: flag("Other", "{{即将删除|测试理由|user=Other}}") },
            { pageid: 5, title: "Unavailable" },
        ],
    });
    expect($(".batdel-warning.cdx-message--inline.cdx-message--warning .cdx-message__icon")).toHaveLength(4);
    expect($(".batdel-warning").toArray().map((ele) => ele.textContent)).toEqual([
        "不可批量删除：挂删模板未给出理由或挂删人，请手动检查",
        "不可批量删除：最后编辑者与挂删人不符，请手动检查",
        "不可批量删除：最后编辑者没有巡查权限，请手动检查",
        "不可批量删除：无法获取页面挂删信息，请手动检查",
    ]);
    expect($(".batdel-error")).toHaveLength(0);
    expect($(".batdel-select:disabled")).toHaveLength(4);
    $("#batdel-control .batdel-selection > button").trigger("click");
    expect($(".batdel-select:checked")).toHaveLength(1);
    expect($("#batdel-control .batdel-count").text()).toBe("已选择 1 / 1 个页面");
    $("#batdel-control .cdx-button--action-destructive").trigger("click");
    await vi.waitFor(() => expect(postWithToken).toHaveBeenCalledOnce());
    expect(prompt).not.toHaveBeenCalled();
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
        action: "delete",
        title: "Valid",
        reason: "批量删除【Category:即将删除的页面】下的页面（[[User_talk:Trusted|Trusted]]的挂删理由：测试理由 ）",
    }), expect.anything());
});
