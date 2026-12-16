import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const source = await readFile(new URL("../../src/groups/zh/checkuser/Group-checkuser.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
    vi.restoreAllMocks();
});

const pageHtml = `
    <div id="mw-content-text">
        <div class="mw-parser-output">
            <h3>第一节<span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="#">编辑</a><span class="mw-editsection-bracket">]</span></span></h3>
            <ul>
                <li><a href="/User:Alice">Alice</a></li>
                <li><a href="/index.php?title=User:Bob">Bob</a></li>
                <li><a href="/User:Alice_Bob">Alice Bob</a></li>
                <li><a href="/User%3AEncoded">Encoded</a></li>
                <li><a href="/User:Subpage/Subpage">Subpage</a></li>
                <li><a href="#">锚点</a></li>
                <li><a href="https://evil.example/User:Eve">Eve</a></li>
                <li><a href="/User:%FF">损坏链接</a></li>
            </ul>
            <h3>第二节<span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="#">编辑</a><span class="mw-editsection-bracket">]</span></span></h3>
            <ul><li><a href="/User:Charlie">Charlie</a></li></ul>
            <table class="navbox"></table>
        </div>
    </div>
`;

const createDeferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

const load = async (writeText = vi.fn().mockResolvedValue(undefined), { html = pageHtml, articlePath = "/$1", uls = (hans) => hans } = {}) => {
    const window = new JSDOM(html, {
        url: "https://zh.moegirl.org.cn/User:Example",
        runScripts: "outside-only",
    }).window;
    currentWindow = window;
    window.$ = jQueryFactory(window);
    const consoleError = vi.spyOn(window.console, "error").mockImplementation(() => {});
    window.wgULS = uls;
    const timers = [];
    vi.spyOn(window, "setInterval").mockImplementation((handler) => {
        timers.push(handler);
        return timers.length;
    });
    const resetTimers = [];
    const originalSetTimeout = window.setTimeout.bind(window);
    vi.spyOn(window, "setTimeout").mockImplementation((handler, delay, ...args) => {
        if (delay === 2000) {
            resetTimers.push(handler);
            return 0;
        }
        return originalSetTimeout(handler, delay, ...args);
    });
    let now = 1000;
    vi.spyOn(window.Date, "now").mockImplementation(() => now);
    Reflect.defineProperty(window.navigator, "clipboard", {
        configurable: true,
        value: { writeText },
    });
    window.mw = {
        config: {
            get: (key) => ({
                wgArticleId: 325714,
                wgIsArticle: true,
                wgArticlePath: articlePath,
            })[key],
        },
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(source);
    await vi.waitFor(() => expect(window.document.querySelectorAll(".copyUsername").length).toBeGreaterThan(0));
    return {
        window,
        writeText,
        timers,
        resetTimers,
        consoleError,
        setNow: (value) => {
            now = value;
        },
    };
};

test("单项复制只识别同站用户链接并正确复位", async () => {
    const { window, writeText, timers, setNow } = await load();
    const buttons = [...window.document.querySelectorAll(".copyUsername")];
    expect(buttons.map((button) => button.dataset.username)).toEqual([
        "User:Alice",
        "User:Bob",
        "User:Alice Bob",
        "User:Encoded",
        "User:Subpage",
        "User:Charlie",
    ]);
    const button = buttons[0];
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("复制成功"));
    expect(writeText).toHaveBeenCalledWith("User:Alice");
    expect(button.dataset.timestamp).toBe("1000");
    setNow(5000);
    timers[0]();
    expect(button.textContent).toBe("复制用户名");
    expect(button.hasAttribute("data-timestamp")).toBe(false);
});

test("单个复制旧请求乱序完成时不会覆盖新反馈", async () => {
    const first = createDeferred();
    const second = createDeferred();
    const writeText = vi.fn()
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise);
    const { window, consoleError, setNow } = await load(writeText);
    const button = window.document.querySelector(".copyUsername");
    button.click();
    button.click();
    second.resolve();
    await vi.waitFor(() => expect(button.textContent).toBe("复制成功"));
    expect(button.dataset.timestamp).toBe("1000");
    setNow(2000);
    first.reject(new Error("old"));
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(button.textContent).toBe("复制成功");
    expect(button.dataset.timestamp).toBe("1000");
});

test("批量复制从站内用户链接收集账号，并在剪贴板写入成功后提示", async () => {
    const deferred = createDeferred();
    const writeText = vi.fn().mockReturnValue(deferred.promise);
    const { window } = await load(writeText);
    const button = window.document.querySelector(".section-username-list");
    expect(button.getAttribute("title")).toBe("共5个用户名");
    button.click();
    expect(writeText).toHaveBeenCalledWith("User:Alice\nUser:Bob\nUser:Alice Bob\nUser:Encoded\nUser:Subpage");
    expect(button.textContent).toBe("复制用户列表");
    deferred.resolve();
    await vi.waitFor(() => expect(button.textContent).toBe("复制列表成功"));
});

test("批量复制写入失败时提示失败而不是成功", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const { window } = await load(writeText);
    const button = window.document.querySelector(".section-username-list");
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("复制失败，请查看控制台"));
    expect(button.textContent).not.toBe("复制列表成功");
});

test("批量复制写入失败时按语言变体提示", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const { window } = await load(writeText, { uls: (hans, hant) => hant ?? hans });
    const button = window.document.querySelector(".section-username-list");
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("複製失敗，請查看控制台"));
    expect(button.textContent).not.toBe("复制失败，请查看控制台");
});

test("批量复制旧请求乱序完成时不会覆盖新反馈", async () => {
    const first = createDeferred();
    const second = createDeferred();
    const writeText = vi.fn()
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise);
    const { window, resetTimers, consoleError } = await load(writeText);
    const button = window.document.querySelector(".section-username-list");
    button.click();
    button.click();
    second.resolve();
    await vi.waitFor(() => expect(button.textContent).toBe("复制列表成功"));
    expect(resetTimers).toHaveLength(1);
    resetTimers[0]();
    expect(button.textContent).toBe("复制用户列表");
    first.reject(new Error("old"));
    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(button.textContent).toBe("复制用户列表");
    expect(resetTimers).toHaveLength(1);
});

test("较早的成功提示定时器不会覆盖后续失败提示，失败提示也会按时复位", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    const { window, resetTimers } = await load(writeText);
    const button = window.document.querySelector(".section-username-list");
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("复制列表成功"));
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("复制失败，请查看控制台"));
    expect(resetTimers).toHaveLength(2);
    resetTimers[0]();
    expect(button.textContent).toBe("复制失败，请查看控制台");
    resetTimers[1]();
    expect(button.textContent).toBe("复制用户列表");
});

test("识别带文章路径前缀及编码冒号的用户链接", async () => {
    const articlePathHtml = `
        <div id="mw-content-text">
            <div class="mw-parser-output">
                <h3>第一节<span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="#">编辑</a><span class="mw-editsection-bracket">]</span></span></h3>
                <ul>
                    <li><a href="/wiki/User:WikiAlice">WikiAlice</a></li>
                    <li><a href="/wiki/User%3AEncodedWiki">EncodedWiki</a></li>
                    <li><a href="/wiki/User:WikiSub/Subpage">Subpage</a></li>
                </ul>
                <table class="navbox"></table>
            </div>
        </div>
    `;
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { window } = await load(writeText, { html: articlePathHtml, articlePath: "/wiki/$1" });
    const buttons = [...window.document.querySelectorAll(".copyUsername")];
    expect(buttons.map((button) => button.dataset.username)).toEqual(["User:WikiAlice", "User:EncodedWiki", "User:WikiSub"]);
    const copyButton = window.document.querySelector(".section-username-list");
    expect(copyButton.getAttribute("title")).toBe("共3个用户名");
    copyButton.click();
    await vi.waitFor(() => expect(copyButton.textContent).toBe("复制列表成功"));
    expect(writeText).toHaveBeenCalledWith("User:WikiAlice\nUser:EncodedWiki\nUser:WikiSub");
});
