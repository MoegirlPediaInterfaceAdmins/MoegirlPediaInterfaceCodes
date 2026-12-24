import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

test("封禁查询失败后保留待查项，后续渲染可重试且不重复插入徽标", async () => {
    const { window } = new JSDOM("<main></main>", { url: "https://example.org/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        const stored = new Map();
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
                        expect(params.list).toBe("blocks");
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
        window.eval(await readFile(new URL("../../src/gadgets/userblocked/Gadget-userblocked.js", import.meta.url), "utf8"));
        const alice = window.document.querySelector("#alice");
        const badgeClasses = () => [...alice.parentElement.querySelectorAll("sup")].map((badge) => badge.className);
        await vi.waitFor(() => expect(alice.classList.contains("unknownBlockInfo")).toBe(true));
        expect(badgeClasses()).toEqual([]);
        expect(alice.classList.contains("markrights")).toBe(false);
        expect(warn).toHaveBeenCalled();

        hooks.get("wikipage.content").fire($(main));
        await vi.waitFor(() => expect(alice.classList.contains("markBlockInfo")).toBe(true));
        expect(requests).toEqual([["Alice"], ["Alice"]]);
        expect(alice.classList.contains("unknownBlockInfo")).toBe(false);
        expect(badgeClasses()).toEqual([]);
        expect(alice.classList.contains("markrights")).toBe(false);
    } finally {
        window.close();
    }
});

test("封禁查询后续分页失败时不写入未封禁结论，后续渲染可重试", async () => {
    const { window } = new JSDOM("<main></main>", { url: "https://example.org/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        const stored = new Map();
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
                        expect(params.list).toBe("blocks");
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
        window.eval(await readFile(new URL("../../src/gadgets/userblocked/Gadget-userblocked.js", import.meta.url), "utf8"));
        const alice = window.document.querySelector("#alice");
        const badgeClasses = () => [...alice.parentElement.querySelectorAll("sup")].map((badge) => badge.className);
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        await new Promise((resolve) => setImmediate(resolve));
        expect(requests).toEqual([["Alice"], ["Alice"]]);
        expect(alice.classList.contains("unknownBlockInfo")).toBe(true);
        expect(alice.classList.contains("markBlockInfo")).toBe(false);
        expect(stored.get("blockCache") ?? {}).not.toHaveProperty("Alice");
        expect(badgeClasses()).toEqual([]);
        expect(alice.classList.contains("markrights")).toBe(false);

        hooks.get("wikipage.content").fire($(main));
        await vi.waitFor(() => expect(alice.classList.contains("markBlockInfo")).toBe(true));
        expect(requests).toEqual([["Alice"], ["Alice"], ["Alice"]]);
        expect(alice.classList.contains("unknownBlockInfo")).toBe(false);
        expect(stored.get("blockCache").Alice).toMatchObject({ isBlocked: false });
        expect(badgeClasses()).toEqual([]);
        expect(alice.classList.contains("markrights")).toBe(false);
    } finally {
        window.close();
    }
});

test.each([
    ["blocked only", ["userblocked"]],
    ["group first", ["usergroup", "userblocked"]],
    ["blocked first", ["userblocked", "usergroup"]],
])("keeps independent gadgets and badge order: %s", async (_name, order) => {
    const { window } = new JSDOM('<main><p><a class="mw-userlink" href="/User:Alice">Alice</a></p><p><a class="mw-userlink" href="/User:Bob">Bob</a></p><p><a class="mw-userlink" href="/User:Charlie">Charlie</a></p><p class="navbox"><a class="mw-userlink" href="/User:Alice">Skip</a></p></main>', { url: "https://example.org/", runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const hooks = new Map();
        const cache = { groups: Object.fromEntries("staff bureaucrat checkuser suppress sysop interface-admin patroller honoredmaintainer techeditor file-maintainer bot flood ipblock-exempt extendedconfirmed manually-confirmed goodeditor special-contributor".split(" ").map((group) => [group, group === "staff" || group === "sysop" ? ["Alice"] : []])) };
        const stores = new Map();
        stores.set("usergroup", new Map([["cache", cache]]));
        const requests = [];
        const warn = vi.fn();
        Object.assign(window, {
            $,
            scheduler: { yield: () => Promise.resolve() },
            LocalObjectStorage: class {
                constructor(namespace) {
                    if (!stores.has(namespace)) {
                        stores.set(namespace, new Map());
                    }
                    this.storage = stores.get(namespace);
                }

                getItem = (key, fallback) => this.storage.get(key) ?? fallback;

                setItem = (key, value) => {
                    this.storage.set(key, value);
                };
            },
            wgULS: (zh) => zh,
            libPrefixNumber: (value, length = 2) => String(value).padStart(length, "0"),
            moment: () => ({ isValid: () => false }),
            mw: {
                config: { get: (keys) => Array.isArray(keys) ? { wgUserName: "Test", libLocalizedNamespaces: { 10: "模板" } } : "Test" },
                log: { warn },
                loader: { addStyleTag: vi.fn() },
                user: { getRights: () => Promise.resolve([]) },
                msg: (key) => key,
                Api: class {
                    post = (params) => {
                        requests.push(params);
                        expect(params.list).toBe("blocks");
                        return Promise.resolve({ query: { blocks: [
                            { id: 1, user: "Alice", by: "Admin", timestamp: "2026-01-01T00:00:00Z", expiry: "infinity", reason: "Full block", allowusertalk: "" },
                            { id: 2, user: "Bob", by: "Admin", timestamp: "2026-01-01T00:00:00Z", expiry: "infinity", reason: "Partial block", restrictions: { namespaces: [10], actions: ["upload"] } },
                        ] } });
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
        for (const gadget of order) {
            window.eval(await readFile(new URL(`../../src/gadgets/${gadget}/Gadget-${gadget}.js`, import.meta.url), "utf8"));
            const selector = gadget === "usergroup" ? ".markrights" : ".markBlockInfo";
            await vi.waitFor(() => expect(window.document.querySelector(selector)).not.toBeNull());
        }
        const [alice, bob, charlie, skipped] = window.document.querySelectorAll("a");
        expect(alice.style.textDecoration).toBe("underline wavy");
        expect(bob.style.textDecoration).toBe("underline dotted");
        expect(alice.nextElementSibling.textContent).toBe("[封+]");
        expect(alice.nextElementSibling.title).toContain("Full block");
        expect(bob.nextElementSibling.textContent).toBe("[限+]");
        expect(bob.nextElementSibling.title).toContain("命名空间：模板");
        expect(bob.nextElementSibling.title).toContain("操作限制：上传文件");
        expect(charlie.nextElementSibling).toBeNull();
        expect(skipped.classList.contains("markBlockInfo")).toBe(false);
        expect([...alice.parentElement.querySelectorAll("sup")].map((element) => element.className)).toEqual(order.includes("usergroup") ? ["detailedBlockInfo", "markrights-staff", "markrights-sysop"] : ["detailedBlockInfo"]);
        expect(requests).toHaveLength(1);
        expect(requests[0].bkusers).toEqual(["Alice", "Bob", "Charlie"]);
        const main = window.document.querySelector("main");
        main.insertAdjacentHTML("beforeend", '<p><a id="new-alice" class="mw-userlink" href="/User:Alice">Alice</a></p>');
        if (order.includes("usergroup")) {
            hooks.get("moegirl.usergroup").fire();
            await vi.waitFor(() => expect(window.document.querySelector("#new-alice").classList.contains("markrights")).toBe(true));
            expect(window.document.querySelector("#new-alice").classList.contains("markBlockInfo")).toBe(false);
        }
        hooks.get("moegirl.userblocked").fire();
        await vi.waitFor(() => expect(window.document.querySelector("#new-alice").nextElementSibling.textContent).toBe("[封+]"));
        expect(requests).toHaveLength(1);
        expect(window.document.querySelectorAll("#new-alice ~ .detailedBlockInfo")).toHaveLength(1);
        expect(warn).not.toHaveBeenCalled();
    } finally {
        window.close();
    }
});
