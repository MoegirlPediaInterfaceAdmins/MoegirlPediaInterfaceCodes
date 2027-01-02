import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/pageInfo/Gadget-pageInfo.js", import.meta.url), "utf8");

const setup = async ({
    skin,
    wgUserName,
    wgRestrictionEdit,
    wgNamespaceNumber = 0,
    wgPageName = "Test",
    wgPageContentModel = "wikitext",
    talkPage = "Talk:Test",
}) => {
    const { window } = new JSDOM(
        '<div id="p-views"><ul class="vector-menu-content-list"></ul></div><div id="pagetools-desktop-container"><div class="edit-button-group"></div></div>',
        { url: "https://example.test/", runScripts: "outside-only" },
    );
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    const config = {
        wgNamespaceNumber,
        wgScriptPath: "",
        wgPageName,
        wgPageContentModel,
        wgIsProbablyEditable: false,
        skin,
        wgUserName,
        wgRestrictionEdit,
    };
    const move = vi.fn();
    const open = vi.fn();
    const loadMessagesIfMissing = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ query: { pages: [{ actions: { edit: false } }] } });
    const popups = [];
    window.$ = $;
    window.wgULS = (hans) => hans;
    window.libGetPageNames = () => ({ talkPage });
    window.libQuickRequest = { open };
    window.matchMedia = () => ({ matches: true, addEventListener: () => {} });
    window.mw = {
        config: { get: (keys) => Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, config[key]])) : config[keys] },
        hook: (name) => ({ fire: ($content) => move(name, $content.attr("data-moe-annotation-popup-content"), $content.data("annotationTooltipOrigin")) }),
        loader: {
            using: vi.fn(() => ({
                done: (onDone) => {
                    onDone();
                    return { fail: () => {} };
                },
            })),
        },
        msg: (key) => key,
        Api: class {
            post = request;
            loadMessagesIfMissing = loadMessagesIfMissing;
        },
    };
    window.OO = { ui: { PopupWidget: class {
        constructor(options) {
            popups.push(options);
            this.$element = $("<div>").append(options.$content);
        }

        toggle = (visible) => this.$element.prop("hidden", !visible);
        updateDimensions = () => {};
    } } };
    await window.eval(source);
    return { document: window.document, $, move, popups, loadMessagesIfMissing, open };
};

test("页顶保护锁独立于正文注解，打开后保存导航弹窗来源且不会重复创建", async () => {
    const { document, $, move, popups, loadMessagesIfMissing } = await setup({ skin: "vector-2022", wgRestrictionEdit: ["sysop"] });
    const trigger = document.querySelector("#p-views .page-info-protection");
    expect(trigger).not.toBeNull();
    expect(document.querySelector(".annotation, .annotation-content, .annotation-popup")).toBeNull();
    expect(document.querySelector(".page-info-protection-content")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(loadMessagesIfMissing).toHaveBeenCalledWith(["protect-level-sysop", "edit"]);
    $(trigger).trigger("mouseenter").trigger("mouseenter");
    expect(popups).toHaveLength(1);
    expect(popups[0].$floatableContainer[0]).toBe(trigger);
    expect(move).toHaveBeenCalledExactlyOnceWith("moegirl.annotation.beforeMove", "", {
        ancestors: expect.arrayContaining([trigger, document.querySelector("#p-views")]),
        noPopups: false,
        inToc: false,
    });
    const popup = document.body.querySelector(":scope > .page-info-protection-popup");
    expect(popup.textContent).toContain("protect-level-sysop");
    expect(popup.querySelector("a")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    $(trigger).trigger($.Event("keydown", { key: "Escape" }));
    expect(popup.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

test("MoeSkin 锁可点开并保留查看原因与编辑请求链接", async () => {
    const { document } = await setup({ skin: "moeskin", wgUserName: "Example" });
    const trigger = document.querySelector(".edit-button-group .page-info-protection");
    trigger.click();
    const links = document.querySelectorAll(".page-info-protection-popup a");
    expect(links[0].getAttribute("href")).toBe("https://example.test/index.php?title=Test&action=edit");
    expect(links[1].textContent).toBe("提出编辑请求");
});

test("关闭前复查鼠标和焦点，离开浮层后才关闭", async () => {
    const { document, $ } = await setup({ skin: "moeskin", wgUserName: "Example" });
    vi.useFakeTimers();
    const trigger = document.querySelector(".page-info-protection");
    trigger.focus();
    trigger.click();
    const popup = document.querySelector(".page-info-protection-popup");
    let hovered = popup;
    const match = $.fn.is;
    vi.spyOn($.fn, "is").mockImplementation(function (selector) {
        return selector === ":hover" ? this[0] === hovered : Reflect.apply(match, this, [selector]);
    });
    try {
        trigger.blur();
        await vi.advanceTimersByTimeAsync(500);
        expect(popup.hidden).toBe(false);

        hovered = trigger;
        $(popup).trigger("mouseleave");
        await vi.advanceTimersByTimeAsync(500);
        expect(popup.hidden).toBe(false);

        hovered = null;
        popup.querySelector("a").focus();
        $(popup).trigger("mouseleave");
        await vi.advanceTimersByTimeAsync(500);
        expect(popup.hidden).toBe(false);

        popup.querySelector("a").blur();
        await vi.advanceTimersByTimeAsync(500);
        expect(popup.hidden).toBe(true);
    } finally {
        $.fn.is.mockRestore();
        vi.useRealTimers();
    }
});

test("技术页面在有保护记录时仅渲染提出编辑请求，不再渲染技术编辑请求", async () => {
    for (const page of [
        { wgNamespaceNumber: 10, wgPageName: "Template:Example", talkPage: "Template_talk:Example" },
        { wgNamespaceNumber: 8, wgPageName: "MediaWiki:Common.css", wgPageContentModel: "css", talkPage: "MediaWiki_talk:Common.css" },
    ]) {
        const { document, open } = await setup({
            skin: "vector-2022",
            wgUserName: "Example",
            wgRestrictionEdit: ["sysop"],
            ...page,
        });
        document.querySelector("#p-views .page-info-protection").click();
        const links = Array.from(document.querySelectorAll(".page-info-protection-popup a"));
        expect(links.map((link) => link.textContent)).toEqual(["提出编辑请求"]);
        links[0].click();
        expect(open).toHaveBeenCalledExactlyOnceWith("edit", undefined, { offerWatch: true });
    }
});

test("技术页面在无保护记录但不可编辑时仅渲染查看原因与提出编辑请求，不再渲染技术编辑请求", async () => {
    for (const page of [
        { wgNamespaceNumber: 10, wgPageName: "Template:Example", talkPage: "Template_talk:Example" },
        { wgNamespaceNumber: 8, wgPageName: "MediaWiki:Common.css", wgPageContentModel: "css", talkPage: "MediaWiki_talk:Common.css" },
    ]) {
        const { document, open } = await setup({
            skin: "moeskin",
            wgUserName: "Example",
            ...page,
        });
        document.querySelector(".edit-button-group .page-info-protection").click();
        const links = Array.from(document.querySelectorAll(".page-info-protection-popup a"));
        expect(links.map((link) => link.textContent)).toEqual(["点此查看原因", "提出编辑请求"]);
        links[1].click();
        expect(open).toHaveBeenCalledExactlyOnceWith("edit", undefined, { offerWatch: true });
    }
});
