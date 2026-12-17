import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/deletion/Gadget-deletion.js", import.meta.url), "utf8");

let window;
afterEach(() => {
    window?.close();
    window = undefined;
});

const createPage = ({ pageid, title, reason, revid }) => ({
    pageid,
    title,
    revid,
    user: "Patroller1",
    content: `{{即将删除|${reason}|user=Patroller1}}`,
    reason,
});

const load = async ({ title, pageName, pages, prompt = null }) => {
    const currentPages = new Map(pages.map((page) => [page.pageid, page]));
    const initialPages = pages.map(({ pageid, title: pageTitle }) => ({ pageid, title: pageTitle }));
    const deleteCalls = [];
    ({ window } = new JSDOM(`<div class="mw-category-generated"><div><ul>${pages.map(({ title: pageTitle }) => `<li><a href="/${pageTitle}">${pageTitle}</a></li>`).join("")}</ul></div></div><ul id="p-cactions"></ul>`, { url: "https://zh.moegirl.org.cn/", runScripts: "outside-only" }));
    const $ = jQueryFactory(window);
    const post = vi.fn((params) => {
        if (params.list === "allusers") {
            return { query: { allusers: [{ name: "Patroller1" }] } };
        }
        if (params.generator === "categorymembers") {
            return { query: { pages: initialPages } };
        }
        if (params.prop === "revisions") {
            const ids = String(params.pageids).split("|").map(Number);
            return {
                query: {
                    pages: ids.map((pageid) => {
                        const page = currentPages.get(pageid);
                        if (!page) {
                            return { pageid: -1, missing: true, title: initialPages.find((entry) => entry.pageid === pageid)?.title };
                        }
                        return {
                            pageid,
                            title: page.title,
                            revisions: [{
                                revid: page.revid,
                                user: page.user,
                                slots: { main: { content: page.content } },
                            }],
                        };
                    }),
                },
            };
        }
        throw new Error(`Unexpected API query: ${JSON.stringify(params)}`);
    });
    const postWithToken = vi.fn((_token, params) => {
        deleteCalls.push(params);
        return {};
    });
    Object.assign(window, {
        $,
        wgULS: (hans) => hans,
        oouiDialog: {
            confirm: vi.fn(() => Promise.resolve(true)),
            prompt: vi.fn(() => Promise.resolve(prompt)),
        },
        mw: {
            config: {
                get: () => ({
                    wgIsArticle: true,
                    wgUserGroups: ["sysop"],
                    wgPageName: pageName,
                    wgUserName: "TestSysop",
                    wgTitle: title,
                }),
            },
            Api: class {
                post = post;
                postWithToken = postWithToken;
            },
            hook: () => ({ fire: vi.fn() }),
            util: {
                addPortletLink: (_portlet, href, text, id, tooltip) => {
                    const link = $("<li>").attr("id", id).append($("<a>").attr({ href, title: tooltip }).text(text));
                    $("#p-cactions").append(link);
                    return link[0];
                },
                wikiUrlencode: (value) => encodeURIComponent(value.replace(/ /g, "_")),
            },
        },
    });
    window.eval(source);
    await window.$.ready;
    return { window, $, post, postWithToken, deleteCalls, currentPages };
};

const waitLoaded = async (window) => {
    await vi.waitFor(() => {
        expect(window.document.querySelector('a[href="/PageA"]').classList.contains("batdel-checked")).toBe(true);
        expect(window.document.querySelector("#ca-batdel a")?.textContent).toBe("批量删除本分类下页面");
    });
};

const openAndSelectAll = ($) => {
    $("#ca-batdel a").trigger("click");
    const checkboxes = $(".batdel-select");
    expect(checkboxes.length).toBeGreaterThan(0);
    checkboxes.prop("checked", true);
};

const itemText = (window, title) => window.document.querySelector(`a[href="/${title}"]`).closest("li").textContent;

test("挂删分类删除前按页面 ID 重新校验，跳过已修改或不存在的页面", async () => {
    const pages = [
        createPage({ pageid: 1, title: "PageA", reason: "测试理由A", revid: 101 }),
        createPage({ pageid: 2, title: "PageB", reason: "测试理由B", revid: 102 }),
        createPage({ pageid: 3, title: "PageC", reason: "测试理由C", revid: 103 }),
    ];
    const { window: pageWindow, $, deleteCalls, currentPages } = await load({ title: "即将删除的页面", pageName: "Category:即将删除的页面", pages });
    await waitLoaded(pageWindow);
    expect($("#ca-batdel").length).toBe(1);
    expect(["PageA", "PageB", "PageC"].every((title) => pageWindow.document.querySelector(`a[href="/${title}"]`).classList.contains("batdel-checked"))).toBe(true);

    currentPages.get(2).revid = 202;
    currentPages.delete(3);

    openAndSelectAll($);
    const submit = [...pageWindow.document.querySelectorAll("#batdel-control button")].find((button) => button.textContent === "提交");
    expect(submit).toBeTruthy();
    submit.click();
    await vi.waitFor(() => expect(pageWindow.document.querySelector("#batdel-control")?.textContent).toContain("删除已完成"));

    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0]).toMatchObject({ action: "delete", pageid: 1 });
    expect(deleteCalls[0]).not.toHaveProperty("title");
    expect(deleteCalls[0].reason).toContain("挂删理由：测试理由A");
    expect(itemText(pageWindow, "PageA")).toContain("删除成功");
    expect(itemText(pageWindow, "PageB")).toContain("已跳过：页面在审核后已被修改");
    expect(itemText(pageWindow, "PageC")).toContain("已跳过：页面已不存在");
    expect(pageWindow.document.querySelector('a[href="/PageB"]').style.textDecoration).not.toBe("line-through");
});

test("普通分类仍可按标题批量删除并保留手填理由", async () => {
    const pages = [{ pageid: 1, title: "PageA" }];
    const { window: pageWindow, $, deleteCalls } = await load({ title: "TestCategory", pageName: "Category:TestCategory", pages, prompt: "手动删除理由" });
    openAndSelectAll($);
    const submit = [...pageWindow.document.querySelectorAll("#batdel-control button")].find((button) => button.textContent === "提交");
    submit.click();
    await vi.waitFor(() => expect(pageWindow.document.querySelector("#batdel-control")?.textContent).toContain("删除已完成"));

    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0]).toMatchObject({ action: "delete", title: "PageA" });
    expect(deleteCalls[0]).not.toHaveProperty("pageid");
    expect(deleteCalls[0].reason).toContain("手动删除理由");
});
