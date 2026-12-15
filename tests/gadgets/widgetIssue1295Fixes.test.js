import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const widgetSource = (name) => readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");

let currentWindow;
afterEach(() => currentWindow?.close());

const createWindow = (html) => {
    currentWindow = new JSDOM(html, { runScripts: "outside-only", url: "https://example.org/" }).window;
    currentWindow.$ = jQueryFactory(currentWindow);
    return currentWindow;
};

const waitForDocumentReady = async (window) => {
    if (window.document.readyState === "complete") {
        return;
    }
    await new Promise((resolve) => {
        window.addEventListener("load", resolve, { once: true });
    });
};

test("CloserButton 在页面加载完成后执行仍会整理现有与后插入的折叠按钮", async () => {
    const window = createWindow(`
        <div id="mw-content-text">
            <div class="closerButton">
                <span class="mw-collapsible-toggle">toggle</span>
                <span class="content">content</span>
            </div>
        </div>
    `);
    await waitForDocumentReady(window);
    window.eval(await widgetSource("CloserButton"));
    window.RLQ[0]();
    await vi.waitFor(() => expect(window.document.querySelector(".mw-collapsible-toggle").style.float).toBe("none"));
    const closerButton = window.document.querySelector(".closerButton");
    expect([...closerButton.children].map((child) => child.className)).toEqual(["content", "mw-collapsible-toggle"]);

    window.document.querySelector("#mw-content-text").insertAdjacentHTML("beforeend", `
        <div class="closerButton">
            <span class="mw-collapsible-toggle">late</span>
            <span class="content">late content</span>
        </div>
    `);
    await vi.waitFor(() => expect(window.document.querySelectorAll(".closerButton .mw-collapsible-toggle")[1].style.float).toBe("none"));
    expect([...window.document.querySelectorAll(".closerButton")[1].children].map((child) => child.className)).toEqual(["content", "mw-collapsible-toggle"]);
});

test("CloserButton 在没有目标时不再安排无限轮询", async () => {
    const window = createWindow("<div id=\"mw-content-text\"></div>");
    const timeout = vi.spyOn(window, "setTimeout");
    window.eval(await widgetSource("CloserButton"));
    window.RLQ[0]();
    window.dispatchEvent(new window.Event("load"));
    expect(timeout.mock.calls.some(([, delay]) => delay === 1000)).toBe(false);
});

test("PhotransButton2 复用已有目标 id 且不覆盖相邻元素的普通 id", async () => {
    const window = createWindow(`
        <div class="photrans-button"><span class="mw-collapsible">toggle 3</span></div>
        <div>body 3</div>
        <div class="photrans-button"><span class="mw-collapsible">toggle 1</span></div>
        <div id="mw-customcollapsible-existing">body 1</div>
        <div class="photrans-button"><span class="mw-collapsible">toggle 2</span></div>
        <div id="keep-me">body 2</div>
        <div id="mw-customcollapsible-collision">body 4</div>
    `);
    let counter = 0;
    Reflect.defineProperty(window, "crypto", {
        configurable: true,
        value: {
            randomUUID: () => {
                counter++;
                return counter === 1 ? "collision" : `uuid-${String(counter)}`;
            },
        },
    });
    const makeCollapsible = vi.fn(function (options) {
        this.addClass("mw-made-collapsible");
        makeCollapsible.options = options;
        return this;
    });
    window.$.fn.makeCollapsible = makeCollapsible;
    window.mw = {
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(await widgetSource("PhotransButton2"));
    await window.RLQ[0][1]();

    const collapsibles = window.document.querySelectorAll(".photrans-button .mw-collapsible");
    const generatedId = collapsibles[0].className.match(/mw-customtoggle-(.+)/)[1];
    expect(generatedId).toBe("uuid-2");
    expect(collapsibles[0].id).toBe("");
    expect(window.document.querySelector("#mw-customcollapsible-collision").id).toBe("mw-customcollapsible-collision");

    expect(collapsibles[1].classList.contains("mw-customtoggle-existing")).toBe(true);
    expect(collapsibles[1].id).toBe("");
    expect(window.document.querySelector("#mw-customcollapsible-existing").id).toBe("mw-customcollapsible-existing");

    expect(collapsibles[2].classList.contains("mw-customtoggle")).toBe(true);
    expect(window.document.querySelector("#keep-me").id).toBe("keep-me");
    expect(window.mw.loader.using).toHaveBeenCalledWith("jquery.makeCollapsible");
    expect(makeCollapsible).toHaveBeenCalledOnce();
    expect(makeCollapsible.options.$customTogglers[0]).toBe(collapsibles[2]);

    const ids = [...window.document.querySelectorAll("[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
});

test("TracklistSongLengthCalc 按包含小时的完整时长计算总时长", async () => {
    const window = createWindow(`
        <div class="tracklist">
            <span class="tracklist-length">3:45</span>
            <span class="tracklist-length">1:02:03</span>
            <span class="total_length"></span>
        </div>
    `);
    window.eval(await widgetSource("TracklistSongLengthCalc"));
    await window.RLQ[0][1]();
    expect(window.document.querySelector(".total_length").textContent).toBe("65:48");
});
