import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/QQVerify/script.js", import.meta.url), "utf8");

it.each([
    { age: -30_000, message: "生成于 0 分钟前", ok: true },
    { age: -61_000, message: "生成时间无效", ok: false },
    { age: 2 * 60 * 60 * 1000 + 1000, message: "已超过 2 小时", ok: false },
])("checks QQVerify against the wiki's clock with a small tolerance ($age ms)", async ({ age, message, ok }) => {
    const { window } = new JSDOM('<div id="QQVerify"></div><div id="QQVerifyPanel"></div>', { runScripts: "outside-only" });
    try {
        const $ = jQueryFactory(window);
        const serverTime = "2025-04-11T12:40:00Z";
        const code = "ABCDEFGHJKMNPQRS";
        const timestamp = Date.parse(serverTime) - age;
        const hash = createHash("sha1").update(`${timestamp}#${code}`).digest("hex");
        const get = vi.fn()
            .mockResolvedValueOnce({ query: { users: [{ name: "Example" }] } })
            .mockResolvedValueOnce({
                curtimestamp: serverTime,
                query: { pages: [{ revisions: [{ user: "Example", slots: { main: { content: `${timestamp}#${hash}` } } }] }] },
            });
        Reflect.defineProperty(window, "crypto", { value: webcrypto });
        Object.assign(window, {
            $,
            TextEncoder,
            mw: {
                config: { get: (key) => ({ wgUserName: "Staff", wgUserGroups: ["sysop"] })[key] },
                loader: { using: vi.fn() },
                Api: class { get = get; },
            },
        });
        window.eval(source);
        await window.RLQ[0][1]();
        $(".qqverify-link").trigger("click");
        const input = $(".qqverify-admin input").val(`12-${code}`);
        $(".qqverify-admin button").trigger("click");
        expect(input.prop("readOnly")).toBe(true);
        await vi.waitFor(() => expect(input.prop("readOnly")).toBe(false));
        expect(get.mock.calls[1][0]).toHaveProperty("curtimestamp", true);
        expect($(".qqverify-verdict").text()).toContain(message);
        expect($(".qqverify-verdict").hasClass("is-ok")).toBe(ok);
    } finally {
        window.close();
    }
});
