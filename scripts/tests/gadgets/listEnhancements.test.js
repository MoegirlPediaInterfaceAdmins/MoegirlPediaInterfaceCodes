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
    expect($(".userlink-avatar")).toHaveLength(24);
    while (frames.length) {
        frames.shift()();
    }
    expect($(".userlink-avatar")).toHaveLength(59);
    expect($(".userlink-avatar-pending")).toHaveLength(0);
    expect(detached.hasAttribute("data-user-avatar-loaded")).toBe(false);
    expect($last.prev().find("img").get(0).loading).toBe("lazy");
    window.close();
});

test("bounds cleanup of detached avatars without consuming the next frame's rendering quota", async () => {
    const { window } = new JSDOM("<main></main>", { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const frames = [];
    const hook = $.Callbacks("memory");
    const unobserve = vi.fn();
    Object.assign(window, {
        $,
        mw: { hook: () => hook },
        requestAnimationFrame: (renderFrame) => frames.push(renderFrame),
        IntersectionObserver: class {
            observe = () => {};
            unobserve = unobserve;
        },
    });
    const links = Array.from({ length: 100 }, (_, i) => `<a class="mw-userlink" href="/User:Name${i}" data-user-avatar="/avatar.png">Name</a>`).join("");
    window.eval(await gadget("UserLinkAvatar"));
    $("main").html(links);
    hook.fire($("main"));
    $("main").html(links);
    hook.fire($("main"));
    frames.shift()();
    expect(unobserve).toHaveBeenCalledTimes(96);
    expect($(".userlink-avatar")).toHaveLength(0);
    frames.shift()();
    expect($(".userlink-avatar")).toHaveLength(24);
    window.close();
});

const makeModerationPage = async (groups = []) => {
    const { window } = new JSDOM("<main></main>", { runScripts: "outside-only" });
    const $ = jQueryFactory(window);
    const hook = $.Callbacks("memory");
    const requests = [];
    const writes = [];
    const retries = [];
    const realTimeout = window.setTimeout.bind(window);
    window.setTimeout = (run, delay) => {
        if (delay >= 1000) {
            return retries.push({ run, delay });
        }
        return realTimeout(run, delay);
    };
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
    const finish = (index, status = 1, ids = requests[index].revids) => {
        const { resolve } = requests[index];
        // eslint-disable-next-line camelcase -- 模拟 MediaWiki 审核 API 的响应字段。
        resolve({ query: { pages: [{ revisions: ids.map((revid) => ({ revid, moderation: { status_code: status } })) }] } });
    };
    window.eval(await gadget("ModerationStatus"));
    return { $, window, requests, retries, writes, render, finish, hook };
};

test("renders successful batches immediately and retries only missing results with exponential delays", async () => {
    const { $, window, requests, retries, writes, render, finish } = await makeModerationPage();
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
    expect(retries[0].delay).toBe(1000);
    retries.shift().run();
    await tick();
    expect(requests[3].revids).toEqual(requests[2].revids);
    finish(3, 1, requests[3].revids.slice(0, 1));
    await tick();
    expect($("[data-mw-revid='102'] .mod-icon")).toHaveLength(1);
    expect(retries[0].delay).toBe(2000);
    retries.shift().run();
    await tick();
    expect(requests[4].revids).toEqual(requests[3].revids.slice(1));
    finish(4);
    await tick();
    expect($("[data-mw-revid='103'] .mod-icon")).toHaveLength(1);
    expect(writes.at(-1).some(({ revid }) => revid === 2)).toBe(false);
    window.close();
});

test("retries only omitted revisions, not bad revisions or invalid moderation results", async () => {
    const { $, window, requests, retries, writes, render, finish, hook } = await makeModerationPage();
    render([2, 3, 4]);
    requests[0].resolve({ query: { badrevids: { 2: {} }, pages: [{ revisions: [{ revid: 3 }] }] } });
    await tick();
    expect(retries).toHaveLength(1);
    retries.shift().run();
    await tick();
    expect(requests[1].revids).toEqual([4]);
    finish(1);
    await tick();
    expect(retries).toHaveLength(0);
    expect($(".mod-icon")).toHaveLength(1);
    expect(writes.at(-1)).toEqual([{ revid: 4, status: 1 }]);
    hook.fire($("main"));
    expect(requests).toHaveLength(2);
    window.close();
});

test("clears its old icon when a reused row reenters the capped list", async () => {
    const { $, window, requests, render, finish, hook } = await makeModerationPage();
    render(Array.from({ length: 151 }, (_, i) => i + 1));
    const $row = $("[data-mw-revid='1']");
    expect($row.children(".mod-icon")).toHaveLength(1);
    $("ul").append($row);
    hook.fire($("main"));
    $row.attr("data-mw-revid", "152");
    $("ul").prepend($row);
    hook.fire($row);
    expect($row.children(".mod-icon")).toHaveLength(0);
    for (let i = 0; i < 3; i++) {
        finish(i);
    }
    await tick();
    expect(requests[3].revids).toEqual([152]);
    finish(3, 2);
    await tick();
    expect($row.children(".mod-icon").attr("title")).toBe("Rejected");
    window.close();
});

test("stops after three requests, but allows a later list refresh to retry", async () => {
    const { $, window, requests, retries, render, hook } = await makeModerationPage();
    render([2]);
    for (let index = 0; index < 3; index++) {
        requests[index].reject(new Error("failed batch"));
        await tick();
        if (index < 2) {
            retries.shift().run();
            await tick();
        }
    }
    expect(requests).toHaveLength(3);
    expect(retries).toHaveLength(0);
    expect($(".mod-icon")).toHaveLength(0);
    hook.fire($("main"));
    expect(requests).toHaveLength(4);
    window.close();
});

test("does not retry revisions that have been removed from the list during backoff", async () => {
    const { window, requests, retries, render, finish } = await makeModerationPage();
    render([2, 3]);
    requests[0].reject(new Error("failed batch"));
    await tick();
    render([2]);
    retries.shift().run();
    await tick();
    expect(Array.from(requests[1].revids)).toEqual([2]);
    finish(1);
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
    const { $, window, requests, retries, render, finish, hook } = await makeModerationPage();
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
    expect(requests).toHaveLength(3);
    retries.shift().run();
    await tick();
    expect(Array.from(requests[3].revids)).toEqual(Array.from({ length: 49 }, (_, i) => i + 102));
    finish(3);
    await tick();
    expect(Array.from(requests[4].revids)).toEqual([201]);
    finish(4, 2);
    await tick();
    expect($reused.children("i.mod-icon").attr("title")).toBe("Rejected");
    await tick();
    expect($("[data-mw-revid='151'] .mod-icon")).toHaveLength(0);
    window.close();
});
