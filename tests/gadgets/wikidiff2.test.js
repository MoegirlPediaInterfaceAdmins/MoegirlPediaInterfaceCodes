import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/wikidiff2/Gadget-wikidiff2.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
});

// 新版首行插入后，旧版第 2 行对应新版第 3 行。所有源码行都以同一截断前缀开头。
const load = async (left, right, { size = 1024 * 1024, contextLines = 1, extraRows = "" } = {}) => {
    const context = "{相同\n".repeat(contextLines);
    const window = new JSDOM(`
        <table class="diff">
            <tr><td colspan="2" class="diff-lineno" id="mw-diff-left-l${left}">第${left}行：</td>
                <td colspan="2" class="diff-lineno">第${right}行：</td></tr>
            ${extraRows}
            <tr><td></td><td class="diff-deletedline">{</td><td></td><td class="diff-addedline">{</td></tr>
        </table>
    `, { runScripts: "outside-only" }).window;
    currentWindow = window;
    const response = (revisions) => ({ query: { pages: [{ revisions }] } });
    const post = vi.fn()
        .mockResolvedValueOnce(response([{ revid: 1, size }, { revid: 2, size: 100 }]))
        .mockResolvedValueOnce(response([
            { revid: 2, slots: { main: { content: `{插入\n${context}{新` } } },
            { revid: 1, slots: { main: { content: `${context}{旧` } } },
        ]));
    window.mw = {
        config: { get: () => ({ wgDiffOldId: 1, wgDiffNewId: 2 }) },
        loader: { using: vi.fn() },
        Api: class {
            post = post;
        },
    };
    window.libCachedCode = { loadFirst: vi.fn(), jsDelivrURLs: () => [] };
    window.Diff = {
        diffLines: vi.fn(() => [
            { count: 1, added: true, value: "{插入\n" },
            { count: contextLines, value: context },
            { count: 1, removed: true, value: "{旧" },
            { count: 1, added: true, value: "{新" },
        ]),
        diffChars: (a, b) => a === b ? [{ value: a }] : [{ removed: true, value: a }, { added: true, value: b }],
    };
    await window.eval(source);
    expect(window.document.querySelectorAll(".diff td div")).toHaveLength(2);
    return { document: window.document, post, diffLines: window.Diff.diffLines };
};

test("重复前缀且双侧行号匹配时，恢复正确的替换行", async () => {
    const { document, diffLines } = await load(2, 3);
    expect(diffLines).toHaveBeenCalledWith("{相同\n{旧", "{插入\n{相同\n{新", expect.anything());
    expect(document.querySelector("del").textContent).toBe("{旧");
    expect(document.querySelector("ins").textContent).toBe("{新");
});

test.each([[2, 2], [1, 3]])("重复前缀但行号错位时保留原文（旧 %i，新 %i）", async (left, right) => {
    const { document, diffLines } = await load(left, right);
    expect(diffLines).toHaveBeenCalledOnce();
    expect(document.querySelector("ins, del")).toBeNull();
    expect([...document.querySelectorAll(".diff td div")].map((div) => div.textContent)).toEqual(["{", "{"]);
});

test("右侧行号包含千位分隔符时按完整行号恢复", async () => {
    const { document } = await load(1382, "1,383", { contextLines: 1381 });
    expect(document.querySelector("del")?.textContent).toBe("{旧");
    expect(document.querySelector("ins")?.textContent).toBe("{新");
});

test("全宽提示行和双格提示行不占用源码行号", async () => {
    const { document } = await load(2, 3, {
        extraRows: '<tr><td colspan="4">提示</td></tr><tr><td>旧版</td><td>新版</td></tr>',
    });
    expect(document.querySelector("del")?.textContent).toBe("{旧");
    expect(document.querySelector("ins")?.textContent).toBe("{新");
});

test("任一修订超过 1 MiB 时只查询大小，跳过源码下载和行比较", async () => {
    const { post, diffLines } = await load(2, 3, { size: 1024 * 1024 + 1 });
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ rvprop: "ids|size" }), { timeout: 5000 });
    expect(diffLines).not.toHaveBeenCalled();
});
