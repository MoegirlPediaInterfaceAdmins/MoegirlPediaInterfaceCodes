import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/SectionPermanentLink/Gadget-SectionPermanentLink.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const tick = () => new Promise((resolve) => setImmediate(resolve));

const load = async (writeText) => {
    const { window } = new JSDOM(`
        <div id="mw-content-text">
            <div class="mw-parser-output">
                <h2 id="Section_1"><span class="mw-headline">Section 1</span></h2>
                <div class="mw-editsection"><span class="mw-editsection-bracket">[</span><a class="mw-editsection-link">编辑</a><span class="mw-editsection-bracket">]</span></div>
            </div>
        </div>
    `, {
        url: "https://zh.moegirl.org.cn/",
        runScripts: "outside-only",
    });
    currentWindow = window;
    const $ = jQueryFactory(window);
    const resetTimers = [];
    const clipboardTimers = [];
    const error = vi.fn();
    window.console.error = error;
    const originalSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
        if (delay === 2000) {
            resetTimers.push(callback);
            return 0;
        }
        if (delay === 5000) {
            clipboardTimers.push(callback);
            return 0;
        }
        return originalSetTimeout(callback, delay, ...args);
    };
    Reflect.defineProperty(window.navigator, "clipboard", {
        configurable: true,
        value: { writeText },
    });
    Object.assign(window, {
        $,
        wgULS: (hans, hant) => hans ?? hant ?? "",
        mw: {
            config: {
                get: (key) => ({
                    wgNamespaceNumber: 1,
                    wgPageName: "Talk:Test",
                    wgRevisionId: 123,
                })[key],
            },
            util: {
                escapeIdForLink: (id) => id,
            },
        },
        libDiscussionUtil: {
            onContentChange: vi.fn(),
        },
    });
    window.eval(source);
    await window.$.ready;
    await tick();
    return {
        window,
        $,
        link: window.document.querySelector(".section-permanent-link"),
        resetTimers,
        clipboardTimers,
        error,
    };
};

test("剪贴板写入成功后才提示复制成功", async () => {
    let resolveWrite;
    const writeText = vi.fn(() => new Promise((resolve) => {
        resolveWrite = resolve;
    }));
    const { $, link, resetTimers } = await load(writeText);

    $(link).trigger("click");
    expect(writeText).toHaveBeenCalledWith("[[Special:PermanentLink/123#Section_1]]");
    expect(link.textContent).toBe("固定链接");

    resolveWrite();
    await tick();
    expect(link.textContent).toBe("复制成功");
    expect(resetTimers).toHaveLength(1);
    resetTimers[0]();
    expect(link.textContent).toBe("固定链接");
});

test("剪贴板写入被拒绝时给出失败提示", async () => {
    const writeText = vi.fn(() => Promise.reject(new Error("denied")));
    const { $, link, error } = await load(writeText);

    $(link).trigger("click");
    await tick();
    expect(link.textContent).toBe("复制失败");
    expect(link.textContent).not.toBe("复制成功");
    expect(error).toHaveBeenCalledTimes(1);
});

test("再次点击后等待新写入期间不保留旧的成功提示", async () => {
    const resolvers = [];
    const writeText = vi.fn(() => new Promise((resolve) => {
        resolvers.push(resolve);
    }));
    const { $, link } = await load(writeText);

    $(link).trigger("click");
    resolvers[0]();
    await tick();
    expect(link.textContent).toBe("复制成功");

    $(link).trigger("click");
    expect(link.textContent).toBe("固定链接");

    resolvers[1]();
    await tick();
    expect(link.textContent).toBe("复制成功");
});

test("写入乱序完成时旧操作不覆盖最新结果", async () => {
    const settlements = [];
    const writeText = vi.fn(() => new Promise((resolve, reject) => {
        settlements.push({ resolve, reject });
    }));
    const { $, link, error } = await load(writeText);

    $(link).trigger("click");
    $(link).trigger("click");
    settlements[1].reject(new Error("denied"));
    await tick();
    expect(link.textContent).toBe("复制失败");

    settlements[0].resolve();
    await tick();
    expect(link.textContent).toBe("复制失败");
    expect(error).toHaveBeenCalledTimes(1);
});

test("剪贴板写入长时间未完成时给出失败提示", async () => {
    const writeText = vi.fn(() => new Promise(() => {}));
    const { $, link, clipboardTimers, error } = await load(writeText);

    $(link).trigger("click");
    expect(link.textContent).toBe("固定链接");
    expect(clipboardTimers).toHaveLength(1);

    clipboardTimers[0]();
    await tick();
    expect(link.textContent).toBe("复制失败");
    expect(error).toHaveBeenCalledTimes(1);
});
