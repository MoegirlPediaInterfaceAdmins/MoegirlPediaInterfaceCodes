import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const source = await readFile(new URL("../../src/gadgets/noteTA/Gadget-noteTA.js", import.meta.url), "utf8");
const vue = await readFile(new URL(import.meta.resolve("vue/dist/vue.runtime.global.prod.js")), "utf8");
const parsed = (text) => ({ parse: { text: { "*": `<div class="mw-collapsible">${text}</div>` } } });

const setup = async (skin = "moeskin", variant = "zh-cn") => {
    const { window } = new JSDOM('<div id="p-noteTA-moeskin"><button></button></div><div id="vector-variants-dropdown"></div><div id="mw-content-text"><div class="mw-parser-output"><div class="noteTA"></div></div></div>', {
        url: "https://mzh.moegirl.org.cn/Test",
        runScripts: "outside-only",
        pretendToBeVisual: true,
    });
    onTestFinished(() => window.close());
    const $ = jQueryFactory(window);
    const Vue = window.eval(`${vue}; Vue`);
    const codex = {
        CdxDialog: {
            props: ["open", "closeButtonLabel"],
            render() {
                return this.open ? Vue.h("section", [Vue.h("button", { title: this.closeButtonLabel, onClick: () => this.$emit("update:open", false) }), this.$slots.default()]) : null;
            },
        },
        CdxMessage: "aside",
        CdxProgressBar: "progress",
    };
    const using = vi.fn().mockResolvedValue((name) => name === "vue" ? Vue : codex);
    const post = vi.fn().mockResolvedValue(parsed("规则"));
    const postWithToken = vi.fn().mockResolvedValue({ options: "success" });
    const makeCollapsible = vi.fn();
    $.fn.makeCollapsible = makeCollapsible;
    let reparse;
    Object.assign(window, {
        $,
        wgULS: (zh) => zh,
        mw: {
            config: { get: () => ({ skin, wgUserVariant: variant, wgUserId: 123, wgUserName: "User", wgPageName: "Test", wgAction: "view" }) },
            loader: { using },
            Api: class { post = post; postWithToken = postWithToken; },
            hook: () => ({ add: (handler) => { reparse = handler; } }),
        },
    });
    window.eval(source);
    const trigger = () => $(skin === "moeskin" ? "#p-noteTA-moeskin button" : "#noteTA-vector-menu-tabs a");
    await vi.waitFor(() => expect($(skin === "moeskin" ? ".noteTAViewer-button" : "#noteTA-vector-menu-tabs a")).toHaveLength(1));
    return { $, window, using, post, postWithToken, makeCollapsible, reparse, trigger };
};

test.each(["moeskin", "vector-2022"])("%s opens on demand and reuses the parsed, collapsible content", async (skin) => {
    const { $, using, post, postWithToken, makeCollapsible, trigger } = await setup(skin);
    expect(using).not.toHaveBeenCalled();
    trigger().trigger($.Event("keydown", { key: "Enter" }));
    await vi.waitFor(() => expect($(".noteTA-dialog-content").text()).toBe("规则"));
    const row = $(".noteTA-dialog-content .mw-collapsible")[0];
    $("section > button").trigger("click");
    await vi.waitFor(() => expect($(".noteTA-dialog-content")).toHaveLength(0));
    trigger().trigger("click");
    await vi.waitFor(() => expect($(".noteTA-dialog-content .mw-collapsible")[0]).toBe(row));
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ action: "parse", variant: "zh-cn", text: "{{noteTA/footer}}\n" }));
    expect(makeCollapsible).toHaveBeenCalledExactlyOnceWith({ collapsed: true });
    expect(postWithToken).not.toHaveBeenCalled();
});

test("changing the rules during a request discards the previous result", async () => {
    const { $, post, trigger, reparse } = await setup();
    let finish;
    post.mockImplementationOnce(() => new Promise((resolve) => {
        finish = resolve;
    }));
    trigger().trigger("click");
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
    $(".noteTA").append('<div class="noteTA-title" data-noteta-code="Example"></div>');
    reparse($(".mw-parser-output"));
    await vi.waitFor(() => expect($("section")).toHaveLength(0));
    trigger().trigger("click");
    await vi.waitFor(() => expect($(".noteTA-dialog-content").text()).toBe("规则"));
    finish(parsed("旧规则"));
    await new Promise((resolve) => setImmediate(resolve));
    expect($(".noteTA-dialog-content").text()).toBe("规则");
});

test("the notice writes only the selected variant; dismissing it is local", async () => {
    const { $, window, postWithToken, using, reparse } = await setup("moeskin", "zh");
    $("#noteTA-lang-disable").trigger("click");
    expect(window.localStorage.getItem("AnnTools-noteTA-alert")).toBe("true");
    expect(postWithToken).not.toHaveBeenCalled();
    window.localStorage.removeItem("AnnTools-noteTA-alert");
    reparse($(".mw-parser-output"));
    await vi.waitFor(() => expect($("#noteTA-lang button[data-lang=zh-hk]")).toHaveLength(1));
    $("#noteTA-lang button[data-lang=zh-hk]").trigger("click");
    expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", { action: "options", assertuser: "User", optionname: "variant", optionvalue: "zh-hk" });
    expect(using).not.toHaveBeenCalled();
});
