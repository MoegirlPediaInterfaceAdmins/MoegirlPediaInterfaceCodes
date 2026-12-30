import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createApi } from "#packages/DisamAssist/src/api.ts";
import type { Client, Page } from "#packages/DisamAssist/src/api.ts";
import { markOptions, resolveRedirect } from "#packages/DisamAssist/src/markers.ts";
import { defaultPreferences } from "#packages/DisamAssist/src/preferences.ts";
import { createQueue } from "#packages/DisamAssist/src/queue.ts";
import { Session } from "#packages/DisamAssist/src/session.ts";
import { extractLinkToPage, replaceLink } from "#packages/DisamAssist/src/wikitext.ts";

const timestamp = "2026-12-29T09:00:00Z";
const page = (title: string, content = "[[歧义词]]"): Page => ({
    title,
    content,
    baseRevId: 42,
    startTimeStamp: timestamp,
    redirect: false,
});

beforeEach(() => {
    vi.stubGlobal("wgULS", (text: string) => text);
    vi.stubGlobal("mw", {
        Title: class {
            constructor(readonly title: string) {}
            getPrefixedText() {
                return this.title.split("#")[0].replaceAll("_", " ");
            }
        },
        config: { get: (key: string) => key === "wgScript" ? "/index.php" : "/$1" },
        util: { getParamValue: (key: string, href: string) => new URL(href, location.href).searchParams.get(key) },
    });
});

afterEach(() => {
    vi.useRealTimers();
});

const setup = (revid?: number) => {
    const post = vi.fn().mockResolvedValue({
        curtimestamp: timestamp,
        query: { pages: [{ title: "A", revisions: [{ content: "[[歧义词]]", revid }] }] },
    });
    const postWithToken = vi.fn().mockResolvedValue({});
    const api = createApi({ post, postWithToken } as unknown as mw.Api, defaultPreferences);
    return { ...api, post, postWithToken };
};

test("消歧义编辑使用实际读取的版本 ID 与查询时间", async () => {
    const { loadPagesBatch, savePage, post, postWithToken } = setup(42);
    const [source] = (await loadPagesBatch(["A"])).values();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ rvprop: "ids|content", curtimestamp: 1 }));
    source.content = "[[目标条目]]";
    await savePage(source, "摘要");
    expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
        title: "A",
        text: "[[目标条目]]",
        baserevid: 42,
        starttimestamp: timestamp,
        minor: true,
        bot: true,
        tags: "Automation tool|DisamAssist",
        watchlist: "nochange",
    }));
    expect(postWithToken.mock.calls[0][1]).not.toHaveProperty("basetimestamp");
});

test("无法读取有效版本 ID 时不提交消歧义编辑", async () => {
    const { loadPagesBatch, savePage, postWithToken } = setup();
    const [source] = (await loadPagesBatch(["A"])).values();
    await expect(savePage(source, "摘要")).rejects.toThrow("无法读取页面版本：A");
    expect(postWithToken).not.toHaveBeenCalled();
});

test("嵌套链接保留显示文字，新锚点优先", () => {
    const text = "[[File:A|图注[[歧义词#一|文字]]]]";
    const link = extractLinkToPage(text, 0, new Set(["歧义词"]));
    if (!link) {
        throw new Error("未找到内层链接");
    }
    expect(replaceLink(text, "目标", link, false)).toBe("[[File:A|图注[[目标#一|文字]]]]");
    expect(replaceLink(text, "目标#二", link, false)).toBe("[[File:A|图注[[目标#二|文字]]]]");
    expect(replaceLink(text, "文字", link, false)).toBe("[[File:A|图注[[文字#一|文字]]]]");
});

test("红链与普通链接统一规范化标题，锚点中的下划线保持不变", () => {
    document.body.innerHTML = `<div id="mw-content-text"><ul>
        <li><a class="new" href="/index.php?title=Foo_bar&amp;redlink=1">红链</a></li>
        <li><a class="new" href="/index.php?title=Foo_bar%23A_B&amp;redlink=1">红链章节</a></li>
        <li><a href="/Foo_bar#A_B">普通章节</a></li>
    </ul></div>`;
    expect(markOptions().map(({ title }) => title)).toEqual(["Foo bar", "Foo bar#A_B", "Foo bar#A_B"]);
});

test("嵌套列表不重复插入候选，遇到重定向循环回退原名", () => {
    document.body.innerHTML = '<div id="mw-content-text"><ul><li><ul><li><a href="/A#B">A</a></li></ul></li></ul></div>';
    expect(markOptions().map(({ title }) => title)).toEqual(["A#B"]);
    const redirects = new Map([["A", "B"], ["B", "C"]]);
    expect(resolveRedirect("A", redirects)).toBe("C");
    redirects.set("C", "B");
    expect(resolveRedirect("A", redirects)).toBe("A");
});

test("非机器人失败后仍按 20 秒间隔提交，排队期间不能重复提交", async () => {
    vi.useFakeTimers();
    const save = vi.fn<Client["savePage"]>().mockRejectedValueOnce(new Error("冲突")).mockResolvedValue(undefined);
    const report = vi.fn();
    const queue = createQueue(save, vi.fn(), report);
    for (const title of ["A", "B", "A"]) {
        queue.enqueue(page(title), "", true);
    }
    await vi.advanceTimersByTimeAsync(19999);
    expect(report).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(queue.pending.size).toBe(0);
});

const fixture = () => {
    const save = vi.fn<Client["savePage"]>().mockResolvedValue(undefined);
    const queue = createQueue(save, vi.fn(), vi.fn());
    const api: Client = {
        getBacklinks: vi.fn().mockResolvedValue({ titles: new Set(["A", "B"]), targets: new Set(["歧义词"]) }),
        loadPagesBatch: vi.fn().mockResolvedValue(new Map([["A", page("A", "[[歧义词]]和[[歧义词|另一个]]")], ["B", page("B")]])),
        fetchRedirects: vi.fn(),
        savePage: save,
    };
    const start = () => new Session("歧义词", { ...defaultPreferences, queryTitleLimit: 2 }, api, queue, vi.fn());
    return { start, api, save, queue };
};

test("跨页复原恢复原坐标，跳过不写入摘要，重新整理不重复处理待存页面", async () => {
    const { start, save, queue } = fixture();
    const first = start();
    await first.nextPage();
    first.choose("新目标");
    first.choose(null);
    expect(first.current?.page.title).toBe("B");
    first.undo();
    expect(first.context[1]).toBe("[[歧义词|另一个]]");
    first.choose();
    expect(first.current?.page.title).toBe("B");
    first.close();
    expect(queue.pending.has("A")).toBe(true);
    const second = start();
    await second.nextPage();
    expect(second.current?.page.title).toBe("B");
    await vi.waitFor(() => {
        expect(queue.pending.size).toBe(0);
    });
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        content: "[[新目标|歧义词]]和[[歧义词|另一个]]",
    }), "[[歧义词]] → [[新目标]]");
});

test("批量加载失败时可重试原队首或仅跳过当前页，不丢弃同批其他页面", async () => {
    const { start, api, save } = fixture();
    vi.mocked(api.loadPagesBatch).mockRejectedValueOnce(new Error("请求失败")).mockRejectedValueOnce(new Error("仍然失败")).mockResolvedValueOnce(new Map([["B", page("B")]]));
    const session = start();
    await session.nextPage();
    expect(session.failedPage).toBe("A");
    expect(session.remaining).toEqual(["A", "B"]);
    expect(session.displayed.size).toBe(0);

    await session.nextPage();
    expect(api.loadPagesBatch).toHaveBeenNthCalledWith(2, ["A", "B"]);
    expect(session.failedPage).toBe("A");
    await session.skipFailedPage();
    expect(api.loadPagesBatch).toHaveBeenNthCalledWith(3, ["B"]);
    expect(session.current?.page.title).toBe("B");
    expect(session.failedPage).toBeNull();
    expect(session.failed).toBe(false);
    expect(session.displayed.has("A")).toBe(true);
    session.choose();
    await vi.waitFor(() => {
        expect(session.loading).toBe(false);
    });
    expect(session.remaining).toEqual([]);
    expect(session.current).toBeNull();
    expect(api.loadPagesBatch).toHaveBeenCalledTimes(3);
    expect(save).not.toHaveBeenCalled();
});

test("入链查询失败时没有可跳过的页面，仍可重试", async () => {
    const { start, api } = fixture();
    vi.mocked(api.getBacklinks).mockRejectedValueOnce(new Error("入链失败"));
    const session = start();
    await session.nextPage();
    expect(session.failed).toBe(true);
    expect(session.failedPage).toBeNull();
    await session.skipFailedPage();
    expect(api.loadPagesBatch).not.toHaveBeenCalled();
    await session.nextPage();
    expect(session.current?.page.title).toBe("A");
});

test("关闭会话后在途页面加载失败不设置失败页", async () => {
    const { start, api } = fixture();
    const session = start();
    const { promise, reject } = Promise.withResolvers<Map<string, Page>>();
    vi.mocked(api.loadPagesBatch).mockReturnValueOnce(promise);
    const result = session.nextPage();
    await vi.waitFor(() => {
        expect(api.loadPagesBatch).toHaveBeenCalledOnce();
    });
    session.close();
    reject(new Error("已关闭"));
    await result;
    expect(session.failed).toBe(false);
    expect(session.failedPage).toBeNull();
    expect(session.loading).toBe(false);
});

test("关闭后迟到的入链查询不会继续加载页面", async () => {
    const { start, api } = fixture();
    const session = start();
    const result = session.nextPage();
    session.close();
    await result;
    expect(api.loadPagesBatch).not.toHaveBeenCalled();
    expect(session.current).toBeNull();
});

test("分页合并重定向入链，变体转换部分失败仍保留其余目标", async () => {
    const post = vi.fn()
        .mockResolvedValueOnce({
            query: { backlinks: [{ title: "别名", redirlinks: [{ title: "A" }] }] },
            "continue": { blcontinue: "next", "continue": "-||" },
        })
        .mockResolvedValueOnce({ query: { backlinks: [{ title: "A" }, { title: "B" }] } })
        .mockRejectedValueOnce(new Error("变体转换失败"))
        .mockResolvedValue({ parse: { text: "<p>歧義詞</p>" } });
    const api = createApi({ post } as unknown as mw.Api, defaultPreferences);
    const { titles, targets } = await api.getBacklinks("歧义词", new AbortController().signal);
    expect(post).toHaveBeenNthCalledWith(2, expect.objectContaining({ blcontinue: "next", "continue": "-||" }));
    expect([...titles]).toEqual(["别名", "A", "B"]);
    expect(targets).toEqual(new Set(["歧义词", "歧義詞", "别名"]));
});

test("撤销深度为零也要等整页检查完成才自动提交，摘要去重", async () => {
    const { api, queue, save } = fixture();
    const session = new Session("歧义词", { ...defaultPreferences, historySize: 0 }, api, queue, vi.fn());
    session.limited = false;
    await session.nextPage();
    session.choose("太阳");
    expect(session.hasChanges).toBe(true);
    expect(session.stored).toBe(0);
    expect(save).not.toHaveBeenCalled();
    session.choose("太阳");
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        content: "[[太阳|歧义词]]和[[太阳|另一个]]",
    }), "[[歧义词]] → [[太阳]]");
    expect(session.history).toHaveLength(0);
});
