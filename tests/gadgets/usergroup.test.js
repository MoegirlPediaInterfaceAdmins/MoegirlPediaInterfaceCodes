import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

test.each([
    [false, "职", "界"],
    [true, "職", "介"],
])("preserves badge rendering and refresh behavior (traditional: %s)", async (traditional, staffLabel, interfaceLabel) => {
    const { window } = new JSDOM("<main></main>", { url: "https://example.org/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        const cache = { groups: Object.fromEntries("staff bureaucrat checkuser suppress sysop interface-admin patroller honoredmaintainer techeditor file-maintainer bot flood ipblock-exempt extendedconfirmed manually-confirmed goodeditor special-contributor".split(" ").map((group) => [group, group === "sysop" || group === "staff" ? ["Alice", "Bob", "Removed"] : []])) };
        const stored = new Map([["cache", cache]]);
        const requests = [];
        const warn = vi.fn();
        const scan = vi.spyOn(window.document, "querySelectorAll");
        let resume;
        const yieldThread = vi.fn(() => new Promise((resolve) => {
            resume = resolve;
        }));
        Object.assign(window, {
            $,
            scheduler: { yield: yieldThread },
            LocalObjectStorage: class {
                getItem = (key, fallback) => stored.get(key) ?? fallback;

                setItem = (key, value) => {
                    stored.set(key, value);
                };
            },
            wgULS: (hans, hant) => traditional ? hant : hans,
            mw: {
                config: { get: () => ({ wgUserName: "Test" }) },
                log: { warn },
                loader: { addStyleTag: vi.fn() },
                user: { getRights: () => Promise.resolve([]) },
                Api: class {
                    post = (params) => {
                        requests.push([...params.bkusers]);
                        return Promise.resolve({ query: { blocks: [] } });
                    };

                    loadMessagesIfMissing = () => Promise.resolve();
                },
                hook: (name) => {
                    if (!hooks.has(name)) {
                        hooks.set(name, $.Callbacks("memory"));
                    }
                    return hooks.get(name);
                },
            },
        });
        const main = window.document.querySelector("main");
        const link = (id, href) => `<p><a id="${id}" class="mw-userlink" href="${href}">${id}</a></p>`;
        main.innerHTML = link("bad-url", "http://[") + link("bad-encoding", "/User:%FF")
            + Array.from({ length: 48 }, (_, index) => link(`alice-${index}`, "/User:Alice")).join("")
            + link("removed", "/User:Removed");
        window.eval(await readFile(new URL("../../src/gadgets/usergroup/Gadget-usergroup.js", import.meta.url), "utf8"));
        await vi.waitFor(() => expect(yieldThread).toHaveBeenCalledOnce());
        const [css] = window.mw.loader.addStyleTag.mock.calls[0];
        expect(css).toContain(`html .markrights-staff::after { content: "${staffLabel}"; }`);
        expect(css).toContain(`html .markrights-interface-admin::after { content: "${interfaceLabel}"; }`);
        expect(css).toContain('html .markrights-sysop::after { content: "管"; }');
        expect(css).not.toMatch(/!important|html\[lang/);
        const removed = window.document.querySelector("#removed");
        removed.closest("p").remove();
        main.insertAdjacentHTML("beforeend", link("new", "/User:Bob"));
        for (let i = 0; i < 10; i++) {
            hooks.get("wikipage.content").fire($(main));
            hooks.get("anntools.usergroup").fire();
        }
        resume();

        await vi.waitFor(() => expect(window.document.querySelector("#new").classList.contains("markBlockInfo")).toBe(true));
        const badgeClasses = (id) => [...window.document.querySelector(`#${id}`).parentElement.querySelectorAll("sup")].map((badge) => badge.className);
        expect(badgeClasses("alice-0")).toEqual(["markrights-staff", "markrights-sysop"]);
        expect(badgeClasses("new")).toEqual(["markrights-staff", "markrights-sysop"]);
        expect(badgeClasses("bad-url")).toEqual([]);
        expect(badgeClasses("bad-encoding")).toEqual([]);
        expect(removed.classList.contains("markrights")).toBe(false);
        expect(removed.nextElementSibling).toBeNull();
        expect(requests).toEqual([["Alice"], ["Bob"]]);
        expect(scan.mock.calls.filter(([selector]) => selector.includes("a.mw-userlink"))).toHaveLength(2);
        expect(warn).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});

test("封禁查询失败后保留待查项，后续渲染可重试且不重复插入徽标", async () => {
    const { window } = new JSDOM("<main></main>", { url: "https://example.org/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        const cache = { groups: Object.fromEntries("staff bureaucrat checkuser suppress sysop interface-admin patroller honoredmaintainer techeditor file-maintainer bot flood ipblock-exempt extendedconfirmed manually-confirmed goodeditor special-contributor".split(" ").map((group) => [group, group === "sysop" || group === "staff" ? ["Alice"] : []])) };
        const stored = new Map([["cache", cache]]);
        const requests = [];
        const warn = vi.fn();
        let failNextBlocks = true;
        Object.assign(window, {
            $,
            scheduler: { yield: () => Promise.resolve() },
            LocalObjectStorage: class {
                getItem = (key, fallback) => stored.get(key) ?? fallback;

                setItem = (key, value) => {
                    stored.set(key, value);
                };
            },
            wgULS: (zh) => zh,
            mw: {
                config: { get: () => ({ wgUserName: "Test" }) },
                log: { warn },
                loader: { addStyleTag: vi.fn() },
                user: { getRights: () => Promise.resolve([]) },
                Api: class {
                    post = (params) => {
                        requests.push([...params.bkusers]);
                        if (failNextBlocks) {
                            failNextBlocks = false;
                            return Promise.reject(new Error("temporary failure"));
                        }
                        return Promise.resolve({ query: { blocks: [] } });
                    };

                    loadMessagesIfMissing = () => Promise.resolve();
                },
                hook: (name) => {
                    if (!hooks.has(name)) {
                        hooks.set(name, $.Callbacks("memory"));
                    }
                    return hooks.get(name);
                },
            },
        });
        const main = window.document.querySelector("main");
        main.innerHTML = '<p><a id="alice" class="mw-userlink" href="/User:Alice">Alice</a></p>';
        window.eval(await readFile(new URL("../../src/gadgets/usergroup/Gadget-usergroup.js", import.meta.url), "utf8"));
        const alice = window.document.querySelector("#alice");
        const badgeClasses = () => [...alice.parentElement.querySelectorAll("sup")].map((badge) => badge.className);
        await vi.waitFor(() => expect(alice.classList.contains("unknownBlockInfo")).toBe(true));
        expect(badgeClasses()).toEqual(["markrights-staff", "markrights-sysop"]);
        expect(warn).toHaveBeenCalled();

        hooks.get("wikipage.content").fire($(main));
        await vi.waitFor(() => expect(alice.classList.contains("markBlockInfo")).toBe(true));
        expect(requests).toEqual([["Alice"], ["Alice"]]);
        expect(alice.classList.contains("unknownBlockInfo")).toBe(false);
        expect(badgeClasses()).toEqual(["markrights-staff", "markrights-sysop"]);
    } finally {
        window.close();
    }
});

test("封禁查询后续分页失败时不写入未封禁结论，后续渲染可重试", async () => {
    const { window } = new JSDOM("<main></main>", { url: "https://example.org/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        const cache = { groups: Object.fromEntries("staff bureaucrat checkuser suppress sysop interface-admin patroller honoredmaintainer techeditor file-maintainer bot flood ipblock-exempt extendedconfirmed manually-confirmed goodeditor special-contributor".split(" ").map((group) => [group, group === "sysop" || group === "staff" ? ["Alice"] : []])) };
        const stored = new Map([["cache", cache]]);
        const requests = [];
        const warn = vi.fn();
        let blockCalls = 0;
        Object.assign(window, {
            $,
            scheduler: { yield: () => Promise.resolve() },
            LocalObjectStorage: class {
                getItem = (key, fallback) => stored.get(key) ?? fallback;

                setItem = (key, value) => {
                    stored.set(key, value);
                };
            },
            wgULS: (zh) => zh,
            mw: {
                config: { get: () => ({ wgUserName: "Test" }) },
                log: { warn },
                loader: { addStyleTag: vi.fn() },
                user: { getRights: () => Promise.resolve([]) },
                Api: class {
                    post = (params) => {
                        requests.push([...params.bkusers]);
                        blockCalls += 1;
                        if (blockCalls === 1) {
                            return Promise.resolve({ "continue": { bkcontinue: "next" }, query: { blocks: [] } });
                        }
                        if (blockCalls === 2) {
                            return Promise.reject(new Error("later page failed"));
                        }
                        return Promise.resolve({ query: { blocks: [] } });
                    };

                    loadMessagesIfMissing = () => Promise.resolve();
                },
                hook: (name) => {
                    if (!hooks.has(name)) {
                        hooks.set(name, $.Callbacks("memory"));
                    }
                    return hooks.get(name);
                },
            },
        });
        const main = window.document.querySelector("main");
        main.innerHTML = '<p><a id="alice" class="mw-userlink" href="/User:Alice">Alice</a></p>';
        window.eval(await readFile(new URL("../../src/gadgets/usergroup/Gadget-usergroup.js", import.meta.url), "utf8"));
        const alice = window.document.querySelector("#alice");
        const badgeClasses = () => [...alice.parentElement.querySelectorAll("sup")].map((badge) => badge.className);
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        await new Promise((resolve) => setImmediate(resolve));
        expect(requests).toEqual([["Alice"], ["Alice"]]);
        expect(alice.classList.contains("unknownBlockInfo")).toBe(true);
        expect(alice.classList.contains("markBlockInfo")).toBe(false);
        expect(stored.get("blockCache") ?? {}).not.toHaveProperty("Alice");
        expect(badgeClasses()).toEqual(["markrights-staff", "markrights-sysop"]);

        hooks.get("wikipage.content").fire($(main));
        await vi.waitFor(() => expect(alice.classList.contains("markBlockInfo")).toBe(true));
        expect(requests).toEqual([["Alice"], ["Alice"], ["Alice"]]);
        expect(alice.classList.contains("unknownBlockInfo")).toBe(false);
        expect(stored.get("blockCache").Alice).toMatchObject({ isBlocked: false });
        expect(badgeClasses()).toEqual(["markrights-staff", "markrights-sysop"]);
    } finally {
        window.close();
    }
});
