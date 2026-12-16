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

const installMakeCollapsible = (window) => {
    const makeCollapsible = vi.fn(function (options = {}) {
        return this.each(function () {
            const $panel = window.$(this);
            if ($panel.data("mw-made-collapsible")) {
                return;
            }
            let $togglers = options.$customTogglers ? window.$(options.$customTogglers) : window.$();
            if (!$togglers.length) {
                $togglers = window.$("<button type=\"button\" class=\"mw-collapsible-toggle mw-collapsible-toggle-default\"></button>").prependTo($panel);
            }
            const setExpanded = (expanded) => {
                $panel.toggleClass("mw-collapsed", !expanded);
                $panel.trigger(expanded ? "beforeExpand.mw-collapsible" : "beforeCollapse.mw-collapsible");
                $panel.trigger(expanded ? "afterExpand.mw-collapsible" : "afterCollapse.mw-collapsible");
            };
            $togglers.on("click keydown", (event) => {
                if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") {
                    return;
                }
                event.preventDefault();
                setExpanded($panel.hasClass("mw-collapsed"));
            });
            $panel.addClass("mw-made-collapsible").data("mw-made-collapsible", true).data("mw-collapsible", {
                expand: () => setExpanded(true),
                collapse: () => setExpanded(false),
                toggle: () => setExpanded($panel.hasClass("mw-collapsed")),
            });
            if ($panel.hasClass("mw-collapsed")) {
                setExpanded(false);
            }
        });
    });
    window.$.fn.makeCollapsible = makeCollapsible;
    return makeCollapsible;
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
    const observe = vi.spyOn(window.MutationObserver.prototype, "observe");
    window.eval(await widgetSource("CloserButton"));
    window.RLQ[0]();
    if (window.document.readyState === "loading") {
        window.document.dispatchEvent(new window.Event("DOMContentLoaded"));
    }
    await vi.waitFor(() => expect(observe).toHaveBeenCalledOnce());
    expect(timeout.mock.calls.some(([, delay]) => delay === 1000)).toBe(false);
});

test("PhotransButton2 生成唯一目标 id，并显式绑定已有 id 的目标", async () => {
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
    const makeCollapsible = installMakeCollapsible(window);
    window.mw = {
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(await widgetSource("PhotransButton2"));
    await window.RLQ[0][1]();

    const buttons = window.document.querySelectorAll(".photrans-button");
    const collapsibles = window.document.querySelectorAll(".photrans-button .mw-collapsible");
    const targets = [...buttons].map((button) => button.nextElementSibling);
    expect(targets[0].id).toBe("mw-customcollapsible-uuid-2");
    expect(collapsibles[0].classList.contains("mw-customtoggle-uuid-2")).toBe(true);
    expect(window.document.querySelector("#mw-customcollapsible-collision").id).toBe("mw-customcollapsible-collision");
    expect(targets[1].id).toBe("mw-customcollapsible-existing");
    expect(targets[2].id).toBe("keep-me");

    expect(window.mw.loader.using).toHaveBeenCalledWith("jquery.makeCollapsible");
    expect(makeCollapsible).toHaveBeenCalledTimes(3);
    for (const [index, trigger] of [...collapsibles].entries()) {
        window.$(trigger).trigger("click");
        expect(targets[index].classList.contains("mw-collapsed")).toBe(true);
        window.$(trigger).trigger("click");
        expect(targets[index].classList.contains("mw-collapsed")).toBe(false);
    }

    const ids = [...window.document.querySelectorAll("[id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
});

test("PhotransButton2 在已有自定义 ID 含标点时仍绑定同组触发器", async () => {
    const window = createWindow(`
        <div class="photrans-button"><span class="mw-collapsible">photrans</span></div>
        <div id="mw-customcollapsible-a.b">body</div>
        <span class="mw-customtoggle-a.b">other</span>
    `);
    const makeCollapsible = installMakeCollapsible(window);
    window.mw = {
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(await widgetSource("PhotransButton2"));
    await window.RLQ[0][1]();

    const trigger = window.document.querySelector(".photrans-button .mw-collapsible");
    const target = window.document.querySelector(".photrans-button").nextElementSibling;
    const otherTrigger = target.nextElementSibling;
    expect(makeCollapsible).toHaveBeenCalledOnce();
    expect(trigger.classList.contains("mw-customtoggle")).toBe(true);
    expect(trigger.classList.contains("mw-customtoggle-a.b")).toBe(false);
    expect(otherTrigger.classList.contains("mw-customtoggle")).toBe(true);

    window.$(trigger).trigger("click");
    expect(target.classList.contains("mw-collapsed")).toBe(true);
    window.$(otherTrigger).trigger("click");
    expect(target.classList.contains("mw-collapsed")).toBe(false);
});

test("PhotransButton2 遇到重复自定义面板 ID 时只切换当前目标", async () => {
    const window = createWindow(`
        <div class="photrans-button"><span class="mw-collapsible">photrans</span></div>
        <div id="mw-customcollapsible-dup">body 1</div>
        <div id="mw-customcollapsible-dup">body 2</div>
        <span class="mw-customtoggle-dup">other</span>
    `);
    const makeCollapsible = installMakeCollapsible(window);
    window.mw = {
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(await widgetSource("PhotransButton2"));
    await window.RLQ[0][1]();

    const trigger = window.document.querySelector(".photrans-button .mw-collapsible");
    const target = window.document.querySelector(".photrans-button").nextElementSibling;
    const otherPanel = target.nextElementSibling;
    const otherTrigger = otherPanel.nextElementSibling;
    expect(makeCollapsible).toHaveBeenCalledOnce();
    expect(otherTrigger.classList.contains("mw-customtoggle")).toBe(false);

    window.$(trigger).trigger("click");
    expect(target.classList.contains("mw-collapsed")).toBe(true);
    expect(otherPanel.classList.contains("mw-collapsed")).toBe(false);
});

test("PhotransButton2 兼容已初始化的折叠面板", async () => {
    const window = createWindow(`
        <div class="photrans-button"><span class="mw-collapsible">photrans</span></div>
        <div id="initialized">body</div>
    `);
    const makeCollapsible = installMakeCollapsible(window);
    const target = window.document.querySelector("#initialized");
    window.$(target).makeCollapsible();
    makeCollapsible.mockClear();
    window.mw = {
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(await widgetSource("PhotransButton2"));
    await window.RLQ[0][1]();

    const trigger = window.document.querySelector(".photrans-button .mw-collapsible");
    expect(makeCollapsible).not.toHaveBeenCalled();
    expect(target.querySelector(".mw-collapsible-toggle-default").style.display).toBe("none");
    window.$(trigger).trigger("click");
    expect(target.classList.contains("mw-collapsed")).toBe(true);
    window.$(trigger).trigger("click");
    expect(target.classList.contains("mw-collapsed")).toBe(false);
});

test("PhotransButton2 为已初始化的折叠面板提供键盘控制并同步 aria-expanded", async () => {
    const window = createWindow(`
        <div class="photrans-button"><span class="mw-collapsible">photrans</span></div>
        <div id="initialized">body</div>
    `);
    const makeCollapsible = installMakeCollapsible(window);
    const target = window.document.querySelector("#initialized");
    window.$(target).makeCollapsible();
    makeCollapsible.mockClear();
    window.mw = {
        loader: {
            using: vi.fn().mockResolvedValue(undefined),
        },
    };
    window.eval(await widgetSource("PhotransButton2"));
    await window.RLQ[0][1]();

    const trigger = window.document.querySelector(".photrans-button .mw-collapsible");
    expect(makeCollapsible).not.toHaveBeenCalled();
    expect(trigger.getAttribute("role")).toBe("button");
    expect(trigger.getAttribute("tabindex")).toBe("0");
    expect(trigger.getAttribute("aria-controls")).toBe("initialized");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    const enter = window.$.Event("keydown", { key: "Enter" });
    window.$(trigger).trigger(enter);
    expect(enter.isDefaultPrevented()).toBe(true);
    expect(target.classList.contains("mw-collapsed")).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    window.$(trigger).trigger(window.$.Event("keydown", { key: " " }));
    expect(target.classList.contains("mw-collapsed")).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    target.classList.add("mw-collapsed");
    window.$(target).trigger("afterCollapse.mw-collapsible");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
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

test("TracklistSongLengthCalc 保留与曲目数一致的模块结果", async () => {
    const window = createWindow(`
        <div class="tracklist">
            <span class="tracklist-length">3:09</span>
            <span class="tracklist-length">4:55</span>
            <span class="total_length" data-tracklist-count="2" data-tracklist-total="8:04">8:04</span>
        </div>
    `);
    const target = window.document.querySelector(".total_length");
    const originalText = target.firstChild;
    window.eval(await widgetSource("TracklistSongLengthCalc"));
    await window.RLQ[0][1]();
    expect(target.textContent).toBe("8:04");
    expect(target.firstChild).toBe(originalText);
});

test("TracklistSongLengthCalc 对带格式曲长和嵌套曲目沿用旧算法", async () => {
    const window = createWindow(`
        <div class="tracklist">
            <span class="tracklist-length"><small>3:</small>05</span>
            <span class="tracklist-length">未知</span>
            <span class="total_length" data-tracklist-count="2" data-tracklist-total="3:05">3:05</span>
            <div class="tracklist">
                <span class="tracklist-length">约 2:00</span>
                <span class="total_length" data-tracklist-count="1" data-tracklist-total="2:00">2:00</span>
            </div>
        </div>
        <div class="tracklist">
            <span class="tracklist-length">0:01</span>
            <div class="tracklist">
                <span class="tracklist-length">0:02</span>
                <span class="total_length" data-tracklist-count="1" data-tracklist-total="0:02">0:02</span>
            </div>
        </div>
    `);
    window.eval(await widgetSource("TracklistSongLengthCalc"));
    await window.RLQ[0][1]();
    expect([...window.document.querySelectorAll(".total_length")].map((target) => target.textContent)).toEqual(["5:05", "2:00", "0:02"]);
});
