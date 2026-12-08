import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const tick = () => new Promise((resolve) => setImmediate(resolve));
const gadget = (name) => readFile(new URL(`../../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8");

test("queues avatar work once and prioritizes links near the viewport", async () => {
    const { window } = new JSDOM("<main></main>", { url: "https://example.test/", runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const frames = [];
    let intersect;
    const hook = $.Callbacks("memory");
    Object.assign(window, {
        $,
        mw: { hook: () => hook },
        requestAnimationFrame: (renderFrame) => frames.push(renderFrame),
        IntersectionObserver: class {
            constructor(onIntersect) {
                intersect = onIntersect;
            }
            observe = () => {};
            unobserve = () => {};
        },
    });
    $("main").html(Array.from({ length: 60 }, (_, i) => `<a class="mw-userlink" href="/User:Name${i}" data-user-avatar="/avatar.png">Name</a>`).join(""));
    window.eval(await gadget("UserLinkAvatar"));
    hook.fire($("main"));
    hook.fire($("main"));
    expect(frames).toHaveLength(1);
    expect($(".userlink-avatar")).toHaveLength(0);
    const $last = $(".mw-userlink").last();
    intersect([{ target: $last.get(0), isIntersecting: true }]);
    const detached = $(".mw-userlink").first().remove().get(0);
    frames.shift()();
    expect($last.prev(".userlink-avatar")).toHaveLength(1);
    expect($(".userlink-avatar").length).toBeLessThanOrEqual(24);
    while (frames.length) {
        frames.shift()();
    }
    expect($(".userlink-avatar")).toHaveLength(59);
    expect($(".userlink-avatar-pending")).toHaveLength(0);
    expect(detached.hasAttribute("data-user-avatar-loaded")).toBe(false);
    expect($last.prev().find("img").get(0).loading).toBe("lazy");
    window.close();
});

const makeModerationPage = async (groups = []) => {
    const { window } = new JSDOM("<main></main>", { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const hook = $.Callbacks("memory");
    const requests = [];
    const writes = [];
    Object.assign(window, {
        $,
        mw: {
            hook: () => hook,
            config: { get: (key) => key === "wgCanonicalSpecialPageName" ? "Watchlist" : groups },
            Api: class {
                post = ({ revids }, { timeout }) => new Promise((resolve, reject) => requests.push({ revids, timeout, resolve, reject }));
            },
            log: { warn: vi.fn() },
        },
        LocalObjectStorage: class {
            getItem = () => groups.length ? [] : [{ revid: 1, status: 1 }];
            setItem = (_key, values) => {
                writes.push(values);
            };
        },
    });
    const render = (ids) => {
        $("main").html(`<ul>${ids.map((id) => `<li class="mw-changeslist-line" data-mw-revid="${id}">revision</li>`).join("")}</ul>`);
        hook.fire($("main"));
    };
    const finish = (index, status = 1) => {
        const { revids, resolve } = requests[index];
        // eslint-disable-next-line camelcase -- 模拟 MediaWiki 审核 API 的响应字段。
        resolve({ query: { pages: [{ revisions: revids.map((revid) => ({ revid, moderation: { status_code: status } })) }] } });
    };
    window.eval(await gadget("ModerationStatus"));
    return { $, window, requests, writes, render, finish, hook };
};

test("shows cached and successful batches without waiting on unrelated requests", async () => {
    const { $, window, requests, writes, render, finish, hook } = await makeModerationPage();
    render([1, 2, ...Array.from({ length: 152 }, (_, i) => i + 2)]);
    expect($("[data-mw-revid='1'] .mod-icon")).toHaveLength(1);
    expect(requests.map(({ revids }) => revids.length)).toEqual([50, 50, 48]);
    expect(new Set(requests.flatMap(({ revids }) => revids)).size).toBe(148);
    expect(requests.every(({ timeout }) => timeout === 15_000)).toBe(true);
    finish(1);
    await tick();
    expect($("[data-mw-revid='52'] .mod-icon")).toHaveLength(1);
    expect($("[data-mw-revid='2'] .mod-icon")).toHaveLength(0);
    requests[2].reject(new Error("failed batch"));
    finish(0, 0);
    await tick();
    expect(requests).toHaveLength(3);
    expect($("[data-mw-revid='2'] .mod-icon")).toHaveLength(2);
    expect(writes.at(-1).some(({ revid }) => revid === 2)).toBe(false);
    hook.fire($("main"));
    expect(requests).toHaveLength(4);
    expect(requests[3].revids).toEqual(requests[2].revids);
    finish(3);
    await tick();
    window.close();
});

test("reuses overlapping results after a refresh without decorating old rows", async () => {
    const { $, window, requests, render, finish } = await makeModerationPage(["sysop"]);
    render(Array.from({ length: 505 }, (_, i) => i + 1));
    const $old = $("[data-mw-revid='1']");
    expect(requests.map(({ revids }) => revids.length)).toEqual([500]);
    render([1, 506]);
    expect(requests).toHaveLength(1);
    finish(0);
    await tick();
    expect($old.find(".mod-icon")).toHaveLength(0);
    expect($("[data-mw-revid='1'] .mod-icon")).toHaveLength(1);
    expect(Array.from(requests[1].revids)).toEqual([506]);
    finish(1, 2);
    await tick();
    expect($("[data-mw-revid='506'] .mod-icon").attr("title")).toBe("Rejected");
    window.close();
});

test("keeps DOM-order caps on partial refresh and only removes stale icons it owns", async () => {
    const { $, window, requests, render, finish, hook } = await makeModerationPage();
    render(Array.from({ length: 160 }, (_, i) => i + 1));
    const $reused = $("[data-mw-revid='1']").append('<span class="mod-icon foreign"></span>');
    const $oldIcon = $reused.children("i.mod-icon");
    expect($oldIcon).toHaveLength(1);
    $reused.attr("data-mw-revid", "201");
    hook.fire($reused);
    expect($reused.children("i.mod-icon")).toHaveLength(0);
    expect($reused.children(".foreign")).toHaveLength(1);
    finish(0);
    finish(1);
    requests[2].resolve({ query: { pages: [{ revisions: [] }] } });
    await tick();
    expect(requests).toHaveLength(4);
    expect(Array.from(requests[3].revids)).toEqual([201]);
    finish(3, 2);
    await tick();
    expect($reused.children("i.mod-icon").attr("title")).toBe("Rejected");
    hook.fire($reused);
    expect(Array.from(requests[4].revids)).toEqual(Array.from({ length: 49 }, (_, i) => i + 102));
    finish(4);
    await tick();
    expect($("[data-mw-revid='151'] .mod-icon")).toHaveLength(0);
    window.close();
});
