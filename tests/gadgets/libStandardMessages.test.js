import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { afterEach, expect, test } from "vitest";

const source = await readFile(new URL("../../src/gadgets/libStandardMessages/Gadget-libStandardMessages.js", import.meta.url), "utf8");

let currentWindow;
afterEach(() => {
    currentWindow?.close();
    currentWindow = undefined;
});

const load = (host, traditional = false) => {
    const { window } = new JSDOM("", {
        url: `https://${host}/`,
        runScripts: "outside-only",
    });
    currentWindow = window;
    const messages = new Map();
    const config = new Map();
    const storage = new Map();
    window.wgULS = (hans, hant) => traditional ? hant : hans;
    window.LocalObjectStorage = class {
        getItem = (key, fallback) => storage.get(key) ?? fallback;
        setItem = (key, value) => {
            storage.set(key, value);
        };
    };
    window.mw = {
        config: {
            get: (key) => {
                if (key === "wgUserLanguage") {
                    return traditional ? "zh-hant" : "zh-hans";
                }
                return config.get(key);
            },
            set: (values) => {
                for (const [key, value] of Object.entries(values)) {
                    config.set(key, value);
                }
            },
        },
        messages: {
            set: (values) => {
                for (const [key, value] of Object.entries(values)) {
                    messages.set(key, value);
                }
            },
        },
        msg: (key) => messages.get(key) ?? key,
        Api: class {},
    };
    window.mw.Api.prototype.loadMessagesIfMissing = () => Promise.resolve(true);
    window.eval(source);
    return {
        config: (key) => config.get(key),
        message: (key) => messages.get(key),
    };
};

test.each([
    ["zh.moegirl.org.cn", "zh"],
    ["mzh.moegirl.org.cn", "zh"],
    ["commons.moegirl.org.cn", "commons"],
])("%s 的 libLocalizedNamespaces 使用本站的 Project 命名空间名称", (host, site) => {
    const { config, message } = load(host);
    const namespaces = config("libLocalizedNamespaces");
    const project = site === "zh" ? "萌娘百科" : "萌娘共享";

    expect(namespaces[4]).toBe(project);
    expect(namespaces[5]).toBe(`${project}讨论`);
    expect(message("project")).toBe(project);
    expect(message("project_talk")).toBe(`${project}讨论`);
});

test("按站点提供两套命名空间名称，其余命名空间共用并随繁简变化", () => {
    const { config } = load("commons.moegirl.org.cn", true);
    const namespaces = config("libLocalizedNamespaces");
    const namespacesBySite = config("libLocalizedNamespacesBySite");

    expect(namespaces).toBe(namespacesBySite.commons);
    expect(namespacesBySite.zh[4]).toBe("萌娘百科");
    expect(namespacesBySite.zh[5]).toBe("萌娘百科討論");
    expect(namespacesBySite.commons[4]).toBe("萌娘共享");
    expect(namespacesBySite.commons[5]).toBe("萌娘共享討論");
    expect(namespacesBySite.zh[2]).toBe("使用者");
    expect(namespacesBySite.commons[2]).toBe("使用者");
    expect(namespacesBySite.zh[274]).toBe("微件");
    expect(namespacesBySite.commons[274]).toBe("微件");
});
