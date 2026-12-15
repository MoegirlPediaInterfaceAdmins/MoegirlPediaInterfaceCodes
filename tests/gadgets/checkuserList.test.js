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
                <li><a href="https://evil.example/User:Eve">Eve</a></li>
                <li><a href="/User:%FF">损坏链接</a></li>
            </ul>
            <h3>第二节<span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="#">编辑</a><span class="mw-editsection-bracket">]</span></span></h3>
            <ul><li><a href="/User:Charlie">Charlie</a></li></ul>
            <table class="navbox"></table>
        </div>
    </div>
`;

const load = async (writeText = vi.fn().mockResolvedValue(undefined)) => {
    const window = new JSDOM(pageHtml, {
        url: "https://zh.moegirl.org.cn/User:Example",
        runScripts: "outside-only",
    }).window;
    currentWindow = window;
    window.$ = jQueryFactory(window);
    vi.spyOn(window.console, "error").mockImplementation(() => {});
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
            })[key],
        },
    };
    window.eval(source);
    await vi.waitFor(() => expect(window.document.querySelectorAll(".copyUsername").length).toBeGreaterThan(0));
    return {
        window,
        writeText,
        timers,
        resetTimers,
        setNow: (value) => {
            now = value;
        },
    };
};

test("单项复制只识别同站用户链接并正确复位", async () => {
    const { window, writeText, timers, setNow } = await load();
    const buttons = [...window.document.querySelectorAll(".copyUsername")];
    expect(buttons.map((button) => button.dataset.username)).toEqual(["User:Alice", "User:Bob", "User:Alice Bob", "User:Charlie"]);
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

test("批量复制从站内用户链接收集账号，并在剪贴板写入成功后提示", async () => {
    const { window, writeText } = await load();
    const button = window.document.querySelector(".section-username-list");
    expect(button.getAttribute("title")).toBe("共3个用户名");
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("复制列表成功"));
    expect(writeText).toHaveBeenCalledWith("User:Alice\nUser:Bob\nUser:Alice Bob");
});

test("批量复制写入失败时提示失败而不是成功", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const { window } = await load(writeText);
    const button = window.document.querySelector(".section-username-list");
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("复制失败，请查看控制台"));
    expect(button.textContent).not.toBe("复制列表成功");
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
