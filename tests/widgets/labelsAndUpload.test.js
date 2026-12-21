import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

let window;
afterEach(() => window?.close());

const mount = async (path, html, mw, setup) => {
    ({ window } = new JSDOM(html, { runScripts: "outside-only", url: "https://example.org/" }));
    const $ = jQueryFactory(window);
    Object.assign(window, { $, mw, wgULS: (value) => value });
    setup?.($);
    if (path === "zh/BilibiliVideo") {
        loadIframePlayer(window);
    }
    window.eval(await readFile(new URL(`../../widgets/${path}/script.js`, import.meta.url), "utf8"));
    const [entry] = window.RLQ;
    await (Array.isArray(entry) ? entry[1] : entry)();
    await setImmediate();
    return $;
};

it("renders the anniversary nickname literally and builds the user link from the actual username", async () => {
    const $ = await mount("zh/MGP10An", '<div id="mgp10an_idlist"></div>', {
        config: { get: () => ({ wgUserId: 2, wgUserName: "A & B", wgMoeNickname: "A &amp; B" }) },
        util: { getUrl: (title) => `/wiki/${encodeURIComponent(title)}` },
    });
    expect($("#mgp10an_idlist").text()).toBe("以及你，A &amp; B！");
    expect($("#mgp10an_idlist a").attr("href")).toBe("/wiki/User%3AA%20%26%20B");
});

it("updates grouped counts literally without replacing usernames or matching module namespace 828 as 8", async () => {
    const $ = await mount("zh/InterfaceScriptActivities", `
        <div class="mgp-isa">
            <table class="mw-changeslist-line mw-collapsible">
                <tr><td class="changedby"><a data-username="Ann (bot)">Ann (bot)</a>（3×）</td></tr>
                <tr class="mw-changeslist-line mw-changeslist-ns-828"><td>
                    <span class="mw-title">Module:Sample</span><a class="mw-userlink" data-username="Ann (bot)">Ann (bot)</a>
                </td></tr>
            </table>
        </div>`);
    expect($(".changedby").text()).toBe("Ann (bot)（1×）");
});

it("keeps the Bilibili part title as text after the line break", async () => {
    const $ = await mount("zh/BilibiliVideo", `
        <div class="bilibili-video-container" data-id="av1" data-subtitle="true">
            <span class="bilibili-title"></span><div class="bilibili-iframe-container"></div>
        </div>`, {
        config: { get: () => 2 },
        hook: () => ({ add: (run) => run() }),
    }, (jquery) => {
        jquery.ajax = ({ success, complete }) => {
            success({ code: 0, data: { title: "Title", pages: [{ cid: 1, part: "A &amp; B" }] } });
            complete();
        };
    });
    expect($(".bilibili-title a br")).toHaveLength(1);
    expect($(".bilibili-title a").text()).toBe("Title [1/1]（1、A &amp; B）");
});

it.each([true, false])("restores the original ignore-warning state (%s) on return to a new upload", async (checked) => {
    const $ = await mount("commons/Upload", `
        <form id="mw-upload-form">
            <textarea id="wpUploadDescription">手动说明</textarea>
            <input id="wpIgnoreWarning" type="checkbox" ${checked ? "checked" : ""}><input id="wpForReUpload" value="0">
            <select id="wpLicense"><option value="copyright">Copyright</option></select>
        </form>`, {
        config: { get: () => "Upload" },
        Api: class {},
        user: { getRights: () => ["reupload"] },
        util: { getParamValue: () => "1", addCSS: vi.fn() },
        html: { escape: (value) => value },
        notify: vi.fn(),
    }, () => {
        window.HTMLElement.prototype.scrollIntoView = vi.fn();
    });
    expect($("#wpIgnoreWarning").prop("checked")).toBe(true);
    $("#suOverwriteCheck").trigger("change");
    expect($("#mw-upload-form").triggerHandler("submit")).toBe(false);
    expect($("#wpIgnoreWarning").prop("checked")).toBe(checked);
    $("#suSourceInput").val("A").trigger("input").val("A $& B").trigger("input");
    expect($("#wpUploadDescription").val()).toBe("源地址：A $& B\n手动说明");
    $("#wpForReUpload").val("1");
    $("#suOverwriteCheck").prop("checked", true).trigger("change");
    expect($("#mw-upload-form").triggerHandler("submit")).toBe(true);
});
