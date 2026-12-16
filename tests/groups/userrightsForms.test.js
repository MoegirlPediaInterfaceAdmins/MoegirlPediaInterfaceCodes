import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, test } from "vitest";

const sources = {
    zhStaff: await readFile(new URL("../../src/groups/zh/staff/Group-staff.js", import.meta.url), "utf8"),
    commonsStaff: await readFile(new URL("../../src/groups/commons/staff/Group-staff.js", import.meta.url), "utf8"),
    sysop: await readFile(new URL("../../src/groups/zh/sysop/Group-sysop.js", import.meta.url), "utf8"),
};

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const createWindow = (html) => {
    currentWindow = new JSDOM(html, { runScripts: "outside-only", url: "https://example.org/" }).window;
    currentWindow.$ = jQueryFactory(currentWindow);
    currentWindow.mw = {
        config: {
            get: (key) => ({
                wgAction: "view",
                wgPageName: "Special:用户权限",
                wgCanonicalSpecialPageName: "Userrights",
            })[key],
        },
    };
    return currentWindow;
};

const optionValues = (window, id) => [...window.document.querySelectorAll(`#${id} option`)].map((option) => option.value);

const runStaff = (window, sourceName) => {
    const original$ = window.$;
    let readyCallback;
    window.$ = (arg) => {
        if (typeof arg === "function") {
            readyCallback = arg;
            return undefined;
        }
        return original$(arg);
    };
    window.eval(sources[sourceName]);
    readyCallback();
};

test.each([
    ["主站 staff", "zhStaff", true],
    ["共享站 staff", "commonsStaff", false],
])("%s 在缺少期限控件或目标选项时跳过初始化，控件存在时仍插入短期限", (_, sourceName, hasWarning) => {
    const missing = createWindow("<div id=\"mw-body\"></div>");
    runStaff(missing, sourceName);
    missing.close();

    const nonSelect = createWindow("<div id=\"mw-body\"></div><div id=\"mw-input-wpExpiry-sysop\"></div>");
    runStaff(nonSelect, sourceName);
    nonSelect.close();

    const noTarget = createWindow("<div id=\"mw-body\"></div><select id=\"mw-input-wpExpiry-sysop\"><option value=\"1 week\">1 week</option></select>");
    runStaff(noTarget, sourceName);
    expect(optionValues(noTarget, "mw-input-wpExpiry-sysop")).toEqual(["1 week"]);
    noTarget.close();

    const normal = createWindow("<div id=\"mw-body\"></div><select id=\"mw-input-wpExpiry-sysop\"><option value=\"1 day\">1 day</option></select>");
    runStaff(normal, sourceName);
    if (hasWarning) {
        expect(normal.document.querySelector("#staff-warning")).not.toBeNull();
    }
    expect(optionValues(normal, "mw-input-wpExpiry-sysop")).toEqual(["30 minutes", "2 hours", "6 hours", "1 day"]);
});

test("sysop 在权限控件或期限选项缺失时逐项跳过，不抛异常", async () => {
    const window = createWindow(`
        <select id="mw-input-wpExpiry-patroller"><option value="1 week">1 week</option></select>
        <select id="mw-input-wpExpiry-flood"><option value="1 week">1 week</option></select>
        <select id="mw-input-wpExpiry-manually-confirmed"><option value="1 week">1 week</option></select>
    `);
    await expect(window.eval(sources.sysop)).resolves.toBeUndefined();
    expect(optionValues(window, "mw-input-wpExpiry-patroller")).toEqual(["1 week"]);
    expect(optionValues(window, "mw-input-wpExpiry-flood")).toEqual(["1 week"]);
    expect(optionValues(window, "mw-input-wpExpiry-manually-confirmed")).toEqual(["1 week"]);

    const nonSelect = createWindow(`
        <div id="mw-input-wpExpiry-patroller"></div>
        <input type="checkbox" id="wpGroup-patroller">
        <div id="mw-input-wpExpiry-flood"></div>
        <div id="mw-input-wpExpiry-manually-confirmed"></div>
        <input type="checkbox" id="wpGroup-manually-confirmed">
    `);
    await expect(nonSelect.eval(sources.sysop)).resolves.toBeUndefined();
});

test("sysop 在用户权限表单完整时插入预置期限并设置默认值", async () => {
    const window = createWindow(`
        <select id="mw-input-wpExpiry-patroller">
            <option value="1 day">1 day</option>
            <option value="1 week">1 week</option>
        </select>
        <input type="checkbox" id="wpGroup-patroller">
        <select id="mw-input-wpExpiry-flood"><option value="1 day">1 day</option></select>
        <select id="mw-input-wpExpiry-manually-confirmed"><option value="1 week">1 week</option></select>
        <input type="checkbox" id="wpGroup-manually-confirmed">
    `);
    await window.eval(sources.sysop);
    expect(optionValues(window, "mw-input-wpExpiry-patroller")).toEqual(["1 day", "1 week", "15 days"]);
    expect(window.document.querySelector("#mw-input-wpExpiry-patroller").value).toBe("15 days");
    expect(optionValues(window, "mw-input-wpExpiry-flood")).toEqual(["2 hours", "6 hours", "12 hours", "1 day"]);
    expect(window.document.querySelector("#mw-input-wpExpiry-manually-confirmed").value).toBe("1 week");
});
