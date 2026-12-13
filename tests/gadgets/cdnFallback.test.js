import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const gadget = (name) => readFile(new URL(`../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8");
const setup = async () => {
    const { window } = new JSDOM("", { url: "https://example.test/", runScripts: "outside-only" });
    onTestFinished(() => window.close());
    const storage = new Map();
    window.LocalObjectStorage = class {
        getItem = (key) => storage.get(key);
        setItem = (key, value) => storage.set(key, value);
    };
    window.URL.createObjectURL = vi.fn(() => "blob:https://example.test/asset");
    window.URL.revokeObjectURL = vi.fn();
    window.eval(await gadget("libCachedCode"));
    return { window, library: window.libCachedCode, storage };
};

test("fixed paths on the jsDelivr chain try one source at a time and stop on success", async () => {
    const { library } = await setup();
    const urls = library.jsDelivrURLs("https://testingcf.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js");
    const load = vi.fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce("loaded");
    expect(await library.loadFirst(urls, load)).toBe("loaded");
    expect(urls).toEqual([
        "https://testingcf.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js",
        "https://cdn.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js",
        "https://fastly.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js",
    ]);
    expect(load.mock.calls).toEqual([[urls[0]], [urls[1]]]);
});

test("HTTP errors are never cached or dispatched as scripts, and success is cached", async () => {
    const { window, library, storage } = await setup();
    const request = vi.fn()
        .mockResolvedValueOnce({ ok: false, status: 403 })
        .mockResolvedValue({ ok: true, text: () => Promise.resolve("/* library */") });
    window.fetch = request;
    const urls = ["https://registry.npmmirror.com/example", "https://cdn.jsdelivr.net/npm/example"];
    const loaded = library.loadFirst(urls, (url) => library.injectCachedCode(url, "script"));
    await vi.waitFor(() => expect(window.document.scripts.length).toBe(1));
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
    await loaded;
    expect(request.mock.calls).toEqual([[urls[0]], [urls[1]]]);
    expect(storage.size).toBe(1);
    expect(await library.getCachedCode(urls[1])).toBe("/* library */");
    expect(request).toHaveBeenCalledTimes(2);
    expect(window.URL.revokeObjectURL).toHaveBeenCalledOnce();
});

test("IPE-N uses module script errors for fallback and preserves site defaults", async () => {
    const { window } = await setup();
    window.mw = { loader: { getState: () => null } };
    window.eval(await gadget("inpageedit-next"));
    const first = window.document.scripts[0];
    expect(first.type).toBe("module");
    expect(first.src).toMatch(/^https:\/\/cdn\.jsdelivr\.net\//);
    first.dispatchEvent(new window.Event("error"));
    await vi.waitFor(() => expect(window.document.scripts[0]?.src).toMatch(/^https:\/\/fastly\.jsdelivr\.net\//));
    const second = window.document.scripts[0];
    expect(second.type).toBe("module");
    expect(second.src.replace("fastly", "cdn")).toBe(first.src);
    second.dispatchEvent(new window.Event("load"));
    await Promise.resolve();
    expect(window.document.scripts.length).toBe(1);
    expect(window.__IPE_MODULES__).toHaveLength(1);
});

test.each(["healthy", "offline", "custom"])("gadget configures market mirror only when the official index is offline: %s", async (mode) => {
    const { window } = await setup();
    window.mw = { loader: { getState: () => null } };
    window.eval(await gadget("inpageedit-next"));
    const official = "https://registry.ipe.wiki/registry.v2.json";
    const getRegistry = mode === "offline"
        ? vi.fn().mockRejectedValue(new Error("offline"))
        : vi.fn().mockResolvedValue({});
    const reconcile = vi.fn().mockResolvedValue(undefined);
    const setDefaults = vi.fn();
    const ctx = {
        market: {
            fetchUrlOf: () => mode === "custom" ? "https://custom.example/registry.json" : official,
            getRegistry,
            reconcile,
        },
        preferences: { setDefaults },
        scope: { isActive: true },
        inject: vi.fn(),
    };
    window.__IPE_MODULES__[0].apply(ctx);
    const [services, configureMarket] = ctx.inject.mock.calls[0];
    expect(services).toEqual(["market"]);
    await configureMarket(ctx);
    expect(setDefaults).toHaveBeenCalledWith("marketPlugins", { [`${official}#page-action-quick-edit`]: {} });
    expect(getRegistry).toHaveBeenCalledTimes(mode === "custom" ? 0 : 1);
    expect(reconcile).toHaveBeenCalledTimes(mode === "offline" ? 1 : 0);
    const overrides = setDefaults.mock.calls.filter(([namespace]) => namespace === "market");
    expect(overrides).toEqual(mode === "offline" ? [["market", {
        registryMirror: "https://cdn.jsdelivr.net/gh/inpageedit/plugin-registry@dist/registry.v2.json",
    }]] : []);
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
});
