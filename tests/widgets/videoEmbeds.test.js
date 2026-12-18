import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

import { loadIframePlayer } from "./iframePlayerHelper.js";

const [qqSource, youkuSource] = await Promise.all(["QQVideo", "YoukuVideo"]
    .map((name) => readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8")));

let window;
afterEach(() => window?.close());

it("waits for jQuery before initializing QQVideo and loads its player on intersection", async () => {
    ({ window } = new JSDOM('<div class="qqVideo" data-id="b0090n5DRSG"></div>', { runScripts: "outside-only" }));
    const target = window.document.querySelector(".qqVideo");
    let notify;
    const observe = vi.fn();
    const unobserve = vi.fn();
    window.IntersectionObserver = class {
        constructor(listener) {
            notify = listener;
        }

        observe = observe;
        unobserve = unobserve;
    };

    expect(window.$).toBeUndefined();
    window.eval(qqSource);
    const [[dependency, initialize]] = window.RLQ;
    expect(dependency).toBe("jquery");
    expect(observe).not.toHaveBeenCalled();

    window.$ = jQueryFactory(window);
    initialize();
    await vi.waitFor(() => expect(observe).toHaveBeenCalledWith(target));
    expect(target.querySelector("iframe")).toBeNull();
    notify([{ target, isIntersecting: false }]);
    expect(target.querySelector("iframe")).toBeNull();
    notify([{ target, isIntersecting: true }]);
    expect(target.querySelector("iframe")?.src).toBe("https://v.qq.com/txp/iframe/player.html?vid=b0090n5DRSG");
    expect(unobserve).toHaveBeenCalledWith(target);
});

it("preserves Youku IDs with optional trailing padding and rejects malformed IDs", async () => {
    const ids = ["XNTIwNTI0NTc2", "XMzg0MTE2NjAxNg=", "XMzg0MTE2NjAxNg==", "X=M", "X===", "X/other"];
    ({ window } = new JSDOM(ids.map((id) => `
        <div class="youku-video-container" data-id="${id}">
            <div class="youku-title"><span class="youku-toggle"></span></div>
            <div class="youku-iframe-container"></div>
        </div>
    `).join(""), { runScripts: "outside-only" }));
    window.$ = jQueryFactory(window);
    const { latestObserver } = loadIframePlayer(window);
    let run;
    window.mw = { hook: () => ({ add: (handler) => {
        run = handler;
    } }) };
    window.eval(youkuSource);
    const [[dependencies, initialize]] = window.RLQ;
    expect(dependencies).toContain("ext.gadget.libIframePlayer");
    initialize();
    run();
    await vi.waitFor(() => expect(latestObserver().observe).toHaveBeenCalledTimes(3));
    const iframes = [...window.document.querySelectorAll(".youku-iframe")];
    expect(iframes.map((iframe) => iframe.getAttribute("src"))).toEqual([null, null, null]);
    latestObserver().triggerAll(true);

    expect(iframes.map((iframe) => iframe.src))
        .toEqual(ids.slice(0, 3).map((id) => `https://player.youku.com/embed/${id}`));
    expect([...window.document.querySelectorAll(".youku-title a")].map((link) => link.href))
        .toEqual(ids.slice(0, 3).map((id) => `https://v.youku.com/v_show/id_${id}.html`));
    expect([...window.document.querySelectorAll("i")].map((error) => error.textContent))
        .toEqual(["id错误", "id错误", "id错误"]);
});
