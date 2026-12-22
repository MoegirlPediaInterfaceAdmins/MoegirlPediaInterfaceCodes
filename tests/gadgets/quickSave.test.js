import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/quickSave/Gadget-quickSave.js", import.meta.url), "utf8");
const rules = JSON.parse(await readFile(new URL("../../src/gadgets/quickSave/Gadget-quickSave.json", import.meta.url), "utf8"));
const board = "萌娘百科:管理员通告版";
const annualArchive = `${board}/存档/2026年`;
const annualContent = "__NEWSECTIONLINK__\n== 甲(2026.03.25) ==\n甲的内容\n\n== 乙(2026.03.25) ==\n乙的内容\n\n== 丙(2026.04.02) ==\n丙的内容";
const archiveSections = (text) => [...text.matchAll(/^== (.+) ==$/gm)].map((match, index) => ({
    level: "2",
    index: String(index + 1),
    line: match[1].replace(/\[\[([^\]]+)\]\]/g, "$1"),
    byteoffset: new TextEncoder().encode(text.slice(0, match.index)).length,
    fromtitle: annualArchive,
}));
let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = async ({
    page = 1,
    pageName = "萌娘百科_talk:讨论版/测试",
    revid = 42,
    viewedRevision = 42,
    currentRevision = 42,
    latest = 42,
    header = true,
    sectionContent = "==Topic==\nBody",
    archiveText = annualContent,
    archiveMissing = false,
    sectionsOverride,
    archiveSectionWikitext,
    configuration = rules,
    configurationText,
    configError,
} = {}) => {
    const { window } = new JSDOM("", { url: "https://example.org/", runScripts: "outside-only" });
    currentWindow = window;
    const $ = jQueryFactory(window);
    const config = { wgUserName: "Test", wgArticleId: page, wgPageName: pageName, wgRevisionId: viewedRevision, wgCurRevisionId: currentRevision };
    const post = vi.fn(({ prop, oldid, section }) => {
        switch (prop) {
            case "revisions":
                if (archiveMissing) {
                    return { query: { pages: [{ missing: true }] } };
                }
                return { query: { pages: [{ revisions: [{ revid: 100, slots: { main: { content: archiveText } } }] }] } };
            case "sections|revid":
                if (oldid === 100) {
                    return { parse: { revid: 100, sections: sectionsOverride ?? archiveSections(archiveText) } };
                }
                return { parse: { revid, sections: [{ anchor: "Topic", index: "2" }] } };
            case "wikitext":
                if (oldid === 100) {
                    const heading = [...archiveText.matchAll(/^== (.+) ==$/gm)][+section - 1];
                    return { parse: { wikitext: { "*": archiveSectionWikitext ?? heading[0] } } };
                }
                return { parse: { wikitext: { "*": sectionContent } } };
            case "info":
                return { query: { pages: { [page]: { lastrevid: typeof latest === "function" ? latest() : latest } } } };
            case "revisions|templates":
                return { query: { pages: [{
                    templates: (typeof header === "function" ? header() : header) ? [{}] : [],
                    revisions: [{ revid: 100 }],
                }] } };
            default:
                throw new Error(prop);
        }
    });
    const edit = vi.fn().mockResolvedValue({ edit: { result: "Success" } });
    const getCachedCode = vi.fn(() => configError ? Promise.reject(configError) : Promise.resolve(configurationText ?? JSON.stringify(configuration)));
    class Widget {
        $element = $("<div>");
        setProgress = vi.fn();
        getData = () => "Topic";
    }
    let dialog;
    Object.assign(window, {
        $,
        TextEncoder,
        TextDecoder,
        wgULS: (zh) => zh,
        libCachedCode: { getCachedCode },
        libDiscussionUtil: { getDiscussionHeader: () => [], onContentChange: vi.fn() },
        mw: {
            config: { get: (key) => config[key] },
            util: { getUrl: (title, params) => `/index.php?title=${title}&${new URLSearchParams(params)}` },
            Api: class {
                post = post;
                postWithToken = edit;
            },
            notify: vi.fn(),
        },
        OO: {
            ui: {
                Widget,
                PanelLayout: Widget,
                FieldLayout: Widget,
                ProgressBarWidget: Widget,
                ProcessDialog: class {},
                Process: class {
                    constructor(promise) {
                        this.result = Promise.resolve(promise);
                    }
                },
                Error: class extends Error {
                    constructor(message, { recoverable = true } = {}) {
                        super(message);
                        this.recoverable = recoverable;
                    }
                },
                WindowManager: class {
                    addWindows = ([instance]) => {
                        dialog = instance;
                        dialog.delayUpdateSize = vi.fn();
                    };
                },
            },
        },
    });
    window.console.error = vi.fn();
    window.eval(source);
    await new Promise((resolve) => $(resolve));
    return { submit: () => dialog.getActionProcess("submit").result, dialog, post, edit, getCachedCode };
};

test.each([
    { viewedRevision: 41 },
    { viewedRevision: 0, currentRevision: 0 },
    { currentRevision: 43 },
])("does not load config or enable the gadget for historical or missing revisions", async (options) => {
    const { dialog, getCachedCode, post, edit } = await load(options);
    expect(dialog).toBeUndefined();
    expect(getCachedCode).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
});
test("loads the on-wiki config with libCachedCode and 30-day revalidation", async () => {
    const { dialog, post, getCachedCode } = await load({ configuration: { _addText: "GHIA metadata", ...rules } });
    expect(dialog).toBeDefined();
    expect(getCachedCode).toHaveBeenCalledTimes(1);
    const [url, timeout, options] = getCachedCode.mock.calls[0];
    expect(new URL(url).searchParams.get("title")).toBe("MediaWiki:Gadget-quickSave.json");
    expect(new URL(url).searchParams.get("action")).toBe("raw");
    expect(new URL(url).searchParams.get("ctype")).toBe("application/json");
    expect(timeout).toBeUndefined();
    expect(options).toEqual({ revalidateAfterMs: 30 * 24 * 60 * 60 * 1000 });
    expect(post).not.toHaveBeenCalled();
});
test.each([
    { configurationText: "<html>error</html>" },
    { configError: new Error("network unavailable") },
])("does not enable quickSave when cached config cannot be read or parsed", async (options) => {
    const { dialog, edit } = await load(options);
    expect(dialog).toBeUndefined();
    expect(edit).not.toHaveBeenCalled();
});
test.each([
    ["萌娘百科_talk:讨论版/测试", expect.stringContaining("{{Saved|")],
    ["萌娘百科_talk:讨论版/群组信息", ""],
])("pins reads and guards source edits on %s", async (pageName, expectedText) => {
    const { submit, post, edit } = await load({ page: 1, pageName });
    await submit();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ oldid: 42, section: "2", prop: "wikitext" }));
    expect(edit.mock.calls[0][1]).toMatchObject({ section: "new", text: "Body", sectiontitle: "Topic" });
    expect(edit.mock.calls[1][1]).toMatchObject({ pageid: 1, section: "2", baserevid: 42, nocreate: true, text: expectedText });
});
test("matches source title rather than the old group page ID", async () => {
    const { submit, edit } = await load({ page: 543140 });
    await submit();
    expect(edit.mock.calls[1][1].text).toContain("{{Saved|");
});
test.each(["萌娘百科_talk:讨论版/测试/存档/2026年12月", "萌娘百科:管理员通告版/存档/2026年", "萌娘百科:其他页面"])("does not enable archival on %s", async (pageName) => {
    const { dialog, edit } = await load({ pageName });
    expect(dialog).toBeUndefined();
    expect(edit).not.toHaveBeenCalled();
});
test("inserts after equal dates, before a later date, retaining all old content and nested headings", async () => {
    const sectionContent = "== 新的通告(2026.03.25) ==\n正文\n=== 子标题 ===\n说明";
    const { submit, edit, dialog } = await load({ pageName: board, sectionContent });
    await submit();
    expect(dialog.progress.$progressLogList.find(".AnnTools_log_message").last().text()).toContain("正在清空段落");
    expect(edit.mock.calls[0][1]).toMatchObject({
        title: annualArchive,
        text: annualContent.replace("== 丙", `${sectionContent}\n\n== 丙`),
        baserevid: 100,
        nocreate: true,
    });
    expect(edit.mock.calls[0][1]).not.toHaveProperty("section");
    expect(edit.mock.calls[1][1]).toMatchObject({ text: "", section: "2", baserevid: 42 });
    expect(edit).toHaveBeenCalledTimes(2);
});
test.each([
    ["2026.01.01", "first"],
    ["2026.12.31", "last"],
])("inserts a new date at the %s edge of the existing archive", async (date, edge) => {
    const sectionContent = `== 新(${date}) ==\n中文正文`;
    const { submit, edit } = await load({ pageName: board, sectionContent });
    await submit();
    const expected = edge === "first"
        ? annualContent.replace("== 甲", `\n${sectionContent}\n\n== 甲`)
        : `${annualContent}\n\n${sectionContent}\n`;
    expect(edit.mock.calls[0][1].text).toBe(expected);
});
test("reads the actual next section rather than rendered titles or headings inside nowiki", async () => {
    const archiveText = "__NEWSECTIONLINK__\n== 甲(2026.03.25) ==\n<nowiki>\n== 假标题 ==\n</nowiki>\n=== 子标题 ===\n子内容\n\n== [[User:测试]](2026.04.02) ==\n原文";
    const sectionContent = "== 新(2026.03.26) ==\n正文";
    const sectionsOverride = archiveSections(archiveText).filter((_, index) => index !== 1);
    const { submit, edit } = await load({ pageName: board, sectionContent, archiveText, sectionsOverride });
    await submit();
    expect(edit.mock.calls[0][1].text).toBe(archiveText.replace("== [[User:测试]]", `${sectionContent}\n\n== [[User:测试]]`));
});
test("does not write if an archive heading is not addressable by section number", async () => {
    const { submit, edit } = await load({
        pageName: board,
        sectionContent: "== 新(2026.03.26) ==\n正文",
        sectionsOverride: [{ level: "2", byteoffset: 1, fromtitle: annualArchive }],
    });
    await expect(submit()).rejects.toMatchObject({ message: expect.stringContaining("无法定位"), recoverable: false });
    expect(edit).not.toHaveBeenCalled();
});
test.each(["UTF-8", "UTF-16", "code points"])("inserts into a Chinese archive independently of %s offsets", async (unit) => {
    const archiveText = annualContent.replace("甲的内容", "中文正文🌙");
    const sectionsOverride = archiveSections(archiveText).map((section) => {
        const prefix = archiveText.slice(0, archiveText.indexOf(`== ${section.line} ==`));
        const byteoffset = { "UTF-8": section.byteoffset, "UTF-16": prefix.length, "code points": [...prefix].length }[unit];
        return { ...section, byteoffset };
    });
    const sectionContent = "== 新的通告(2026.03.25) ==\n正文";
    const { submit, edit } = await load({ pageName: board, sectionContent, archiveText, sectionsOverride });
    await submit();
    expect(edit.mock.calls[0][1].text).toBe(archiveText.replace("== 丙", `${sectionContent}\n\n== 丙`));
});
test("appends the November notice without reading any old archive section content", async () => {
    const sectionContent = "== 【失效】关于启用新版上传界面的通告(2026.11.12) ==\n正文";
    const { submit, post, edit } = await load({ pageName: board, sectionContent });
    await submit();
    expect(edit.mock.calls[0][1].text).toBe(`${annualContent}\n\n${sectionContent}\n`);
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ oldid: 100, prop: "wikitext" }));
});
test.each([
    { archiveSectionWikitext: "== 找不到(2026.04.02) ==" },
    { archiveSectionWikitext: "== 甲(2026.03.25) ==" },
    { archiveText: `${annualContent}\n<nowiki>\n== 丙(2026.04.02) ==\n</nowiki>`, sectionsOverride: archiveSections(annualContent) },
])("refuses to guess a missing, mismatched or ambiguous insertion point", async (options) => {
    const { submit, edit } = await load({ pageName: board, sectionContent: "== 新(2026.03.26) ==\n正文", ...options });
    await expect(submit()).rejects.toMatchObject({ message: expect.stringContaining("无法唯一定位"), recoverable: false });
    expect(edit).not.toHaveBeenCalled();
});
test.each(["无日期", "错误日期(2026.02.29)", "错误年份(2025.03.25)"])("rejects an invalid existing archive date: %s", async (heading) => {
    const { submit, edit } = await load({ pageName: board, sectionContent: "== 新(2026.11.12) ==\n正文", archiveText: `== ${heading} ==\n正文` });
    await expect(submit()).rejects.toMatchObject({ message: expect.stringContaining("存档日期不规范"), recoverable: false });
    expect(edit).not.toHaveBeenCalled();
});
test("retains ambiguous annual archive writes in the existing pending lock", async () => {
    const { submit, edit } = await load({ pageName: board, sectionContent: "== 新(2026.03.26) ==\n正文" });
    edit.mockRejectedValueOnce("http");
    await expect(submit()).rejects.toThrow("未能确认存档结果");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(1);
});
test("does not enable a malformed rule configuration", async () => {
    const { dialog, edit } = await load({ configuration: { rules: [{ titlePattern: ".*", sourceAction: "saved" }] } });
    expect(dialog).toBeUndefined();
    expect(edit).not.toHaveBeenCalled();
});
test("creates a past year's archive from the title date, not the current year", async () => {
    const sectionContent = "== 旧通告(2024.02.29) ==\n正文";
    const { submit, edit } = await load({ pageName: board, sectionContent, archiveMissing: true });
    await submit();
    expect(edit.mock.calls[0][1]).toMatchObject({
        title: `${board}/存档/2024年`,
        text: `__NEWSECTIONLINK__\n\n${sectionContent}\n`,
        createonly: true,
    });
    expect(edit).toHaveBeenCalledTimes(2);
});
test.each(["无日期", "错误日期(2026.02.29)", "错误日期(2026.13.02)"])("rejects missing or invalid dates: %s", async (title) => {
    const { submit, edit } = await load({ pageName: board, sectionContent: `== ${title} ==\n正文` });
    await expect(submit()).rejects.toThrow("有效的日期后缀");
    expect(edit).not.toHaveBeenCalled();
});
test("refuses an archive whose existing headings are not chronological", async () => {
    const archiveText = "== 晚(2026.04.02) ==\n晚\n== 早(2026.03.25) ==\n早";
    const { submit, edit, dialog } = await load({ pageName: board, sectionContent: "== 新(2026.03.26) ==\n正文", archiveText });
    await expect(submit()).rejects.toMatchObject({ message: expect.stringContaining("未按顺序排列"), recoverable: false });
    expect(dialog.progress.$progressLogList.find(".AnnTools_log_status").last().text()).toBe("失败");
    expect(edit).not.toHaveBeenCalled();
});
test("preserves the source when the guarded sorted insertion conflicts", async () => {
    const { submit, edit } = await load({ pageName: board, sectionContent: "== 新(2026.03.26) ==\n正文" });
    edit.mockRejectedValueOnce("editconflict");
    await expect(submit()).rejects.toMatchObject({ recoverable: true });
    expect(edit).toHaveBeenCalledTimes(1);
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
});

test("rejects a stale selection before archiving", async () => {
    const { submit, edit } = await load({ revid: 43 });
    await expect(submit()).rejects.toThrow("原页已变化");
    expect(edit).not.toHaveBeenCalled();
});

test("does not edit a changed source or append again on retry", async () => {
    let reads = 0;
    const { submit, edit } = await load({ latest: () => ++reads === 2 ? 43 : 42 });
    await expect(submit()).rejects.toThrow("存档已写入");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(1);
});

test("handles a conflict between the source check and the edit", async () => {
    const { submit, edit } = await load();
    edit.mockResolvedValueOnce({ edit: { result: "Success" } }).mockRejectedValueOnce("editconflict");
    await expect(submit()).rejects.toThrow("存档已写入");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(2);
});

test("an ambiguous append stops before the source edit and blocks retries", async () => {
    const { submit, edit } = await load();
    edit.mockRejectedValueOnce("http");
    await expect(submit()).rejects.toThrow("未能确认存档结果");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(1);
});

test("a non-success edit response does not count as a confirmed archive", async () => {
    const { submit, edit } = await load();
    edit.mockResolvedValueOnce({ edit: { result: "Failure" } });
    await expect(submit()).rejects.toMatchObject({ message: expect.stringContaining("存档编辑被拒绝"), recoverable: false });
    expect(edit).toHaveBeenCalledTimes(1);
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
});

test("does not append when the source changes before the first write", async () => {
    const { submit, edit } = await load({ latest: 43 });
    await expect(submit()).rejects.toThrow("原页已变化");
    expect(edit).not.toHaveBeenCalled();
});

test("read failures can be retried in the dialog", async () => {
    const { submit, post, edit } = await load();
    const originalPost = post.getMockImplementation();
    post.mockImplementationOnce(originalPost).mockRejectedValueOnce("http");
    await expect(submit()).rejects.toMatchObject({ recoverable: true });
    expect(edit).not.toHaveBeenCalled();
    await submit();
    expect(edit).toHaveBeenCalledTimes(2);
});

test("does not append again if the archive header is unconfirmed", async () => {
    const { submit, edit } = await load({ header: false });
    edit.mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockRejectedValueOnce("http");
    await expect(submit()).rejects.toThrow("存档与原页均已更新");
    await expect(submit()).rejects.toThrow("已阻止重复追加");
    expect(edit).toHaveBeenCalledTimes(3);
});

test("checks the header again on a guarded edit conflict", async () => {
    let reads = 0;
    const { submit, edit, post } = await load({ header: () => ++reads > 1 });
    edit.mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockResolvedValueOnce({ edit: { result: "Success" } })
        .mockRejectedValueOnce("editconflict");
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ rvprop: "ids", rvlimit: 1 }));
    expect(edit.mock.calls[2][1]).not.toHaveProperty("text");
    expect(edit.mock.calls[2][1]).toMatchObject({ baserevid: 100, nocreate: true, prependtext: "{{Template:讨论版页顶/档案馆}}\n" });
});

test.each(["protectedpage", "assertuserfailed", "spamblacklist", "abusefilter-disallowed", "blocked", "cascadeprotected", "permissiondenied", "badtoken", "ratelimited", "editconflict", "readonly"])("clears the lock on %s but only retries transient failures", async (code) => {
    const { submit, edit } = await load();
    edit.mockRejectedValueOnce(code);
    await expect(submit()).rejects.toMatchObject({ recoverable: ["ratelimited", "editconflict", "readonly"].includes(code) });
    await submit();
    expect(edit).toHaveBeenCalledTimes(3);
});
