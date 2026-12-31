import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const gadget = (name) => readFile(new URL(`../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8");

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
