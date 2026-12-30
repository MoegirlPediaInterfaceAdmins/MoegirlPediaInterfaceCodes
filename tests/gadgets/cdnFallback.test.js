import { createHash, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const coreManifestUrl = "https://registry.npmjs.org/@inpageedit%2Fcore/latest";
const coreVersionKey = "AnnTools-ipeNext:core-version:v1";
const coreManifest = (version = "1.2.3") => ({ ok: true, json: () => Promise.resolve({ version }) });
const registryManifest = () => JSON.parse('{"manifest_version":2}');
const healthyRegistry = () => ({ ok: true, json: () => Promise.resolve(registryManifest()) });
const gadget = (name) => readFile(new URL(`../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8");
const setup = async () => {
    const { window } = new JSDOM("", { url: "https://example.test/", runScripts: "outside-only" });
    onTestFinished(() => window.close());
    const storage = new Map();
    window.LocalObjectStorage = class {
        getItem = (key) => storage.get(key);
        setItem = (key, value) => storage.set(key, value);
        removeItem = (key) => storage.delete(key);
    };
    window.URL.createObjectURL = vi.fn(() => "blob:https://example.test/asset");
    window.URL.revokeObjectURL = vi.fn();
    window.eval(await gadget("libCachedCode"));
    return { window, library: window.libCachedCode, storage };
};

test("fixed paths on the jsDelivr chain try one source at a time and stop on success", async () => {
    const { library } = await setup();
    const urls = library.jsDelivrURLs("https://testingcf.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js?rev=1%2B2#entry");
    const load = vi.fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce("loaded");
    expect(await library.loadFirst(urls, load)).toBe("loaded");
    expect(urls).toEqual([
        "https://testingcf.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js?rev=1%2B2#entry",
        "https://cdn.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js?rev=1%2B2#entry",
        "https://fastly.jsdelivr.net/npm/@scope/pkg@1.2.3/dist/index.js?rev=1%2B2#entry",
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
    const loaded = library.loadFirst(urls);
    await vi.waitFor(() => expect(window.document.scripts.length).toBe(1));
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
    await expect(loaded).resolves.toBeUndefined();
    expect(request.mock.calls.map(([url]) => url)).toEqual(urls);
    expect(storage.size).toBe(1);
    expect(await library.getCachedCode(urls[1])).toBe("/* library */");
    expect(request).toHaveBeenCalledTimes(2);
    expect(window.URL.revokeObjectURL).toHaveBeenCalledOnce();
});

test.each([true, false])("rejects bad script bytes and repairs a bad cache when the primary is reachable (%s)", async (reachable) => {
    const { window, library, storage } = await setup();
    const code = "/* trusted package */";
    const integrity = `sha256-${createHash("sha256").update(code).digest("base64")}`;
    const [primary, fallback] = ["https://primary.example/package.js", "https://fallback.example/package.js"];
    const primaryKey = `AnnTools-libCachedCode:v2:${integrity}:${primary}`;
    const options = { revalidateAfterMs: 60_000 };
    Object.assign(window, { Blob, TextDecoder, TextEncoder });
    Reflect.defineProperty(window.crypto, "subtle", { value: webcrypto.subtle });
    const ok = () => new Response(code);
    const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response("/* mismatched response */"))
        .mockResolvedValueOnce(ok());
    if (reachable) {
        fetchMock.mockResolvedValueOnce(ok());
    } else {
        fetchMock.mockRejectedValueOnce(new Error("offline"));
    }
    window.fetch = fetchMock;

    const launch = () => library.loadFirst([primary, fallback], (url) => library.injectVerifiedScript(url, integrity, 1000, options));
    const finish = async (loaded) => {
        await vi.waitFor(() => expect(window.document.scripts).toHaveLength(1));
        window.document.scripts[0].dispatchEvent(new window.Event("load"));
        window.document.scripts[0].remove();
        await loaded;
    };

    await finish(launch());
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init.integrity])).toEqual([[primary, integrity], [fallback, integrity]]);
    expect(storage.has(primaryKey)).toBe(false);

    storage.set(primaryKey, { code: "/* mismatched cache */", fetchedAt: Date.now() });
    await finish(launch());
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([primary, fallback, primary]);
    expect(storage.get(primaryKey)?.code).toBe(reachable ? code : undefined);
    const contents = await Promise.all(window.URL.createObjectURL.mock.calls.map(([blob]) => blob.text()));
    expect(contents).toEqual([code, code]);
});

test("preserves a UTF-8 BOM through verification, caching and injection", async () => {
    const { window, library, storage } = await setup();
    const bytes = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from("/* 字节 */", "utf8")]);
    const integrity = `sha256-${createHash("sha256").update(bytes).digest("base64")}`;
    const primary = "https://primary.example/package.js";
    const fallback = "https://fallback.example/package.js";
    Object.assign(window, { Blob, TextDecoder, TextEncoder });
    Reflect.defineProperty(window.crypto, "subtle", { value: webcrypto.subtle });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(bytes));
    window.fetch = fetchMock;

    for (let i = 0; i < 2; i++) {
        const loaded = library.loadFirst([primary, fallback], (url) => library.injectVerifiedScript(url, integrity));
        await vi.waitFor(() => expect(window.document.scripts).toHaveLength(1));
        window.document.scripts[0].dispatchEvent(new window.Event("load"));
        window.document.scripts[0].remove();
        await loaded;
    }

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(primary, { integrity, signal: expect.any(window.AbortSignal) });
    expect(storage.get(`AnnTools-libCachedCode:v2:${integrity}:${primary}`)?.code).toBe(bytes.toString("utf8"));
    const injections = await Promise.all(window.URL.createObjectURL.mock.calls.map(async ([blob]) => Buffer.from(await blob.arrayBuffer())));
    expect(injections).toEqual([bytes, bytes]);
});

test("IPE-N uses module script errors for fallback and preserves site defaults", async () => {
    const { window } = await setup();
    window.mw = { loader: { getState: () => null } };
    window.fetch = vi.fn((url) => Promise.resolve(url === coreManifestUrl ? coreManifest() : healthyRegistry()));
    window.eval(await gadget("inpageedit-next"));
    await vi.waitFor(() => expect(window.document.scripts).toHaveLength(1));
    const first = window.document.scripts[0];
    expect(first.type).toBe("module");
    expect(first.src).toBe("https://cdn.jsdelivr.net/npm/@inpageedit/core@1.2.3/dist/index.js");
    first.dispatchEvent(new window.Event("error"));
    await vi.waitFor(() => expect(window.document.scripts[0]?.src).toMatch(/^https:\/\/fastly\.jsdelivr\.net\//));
    const second = window.document.scripts[0];
    expect(second.type).toBe("module");
    expect(second.src.replace("fastly", "cdn")).toBe(first.src);
    second.dispatchEvent(new window.Event("load"));
    await Promise.resolve();
    expect(window.document.scripts.length).toBe(1);
    expect(window.__IPE_MODULES__).toHaveLength(1);
    expect(window.fetch.mock.calls.filter(([url]) => url === coreManifestUrl)).toHaveLength(1);
});

test.each([
    ["healthy", "cdn"],
    ["custom", "fastly"],
    ["offline", "cdn"],
    ["offline", "fastly"],
    ["offline", "testingcf"],
    ["offline-cached", "fastly"],
])("sets the effective market source before Core finishes loading (index: %s, core: %s)", async (mode, coreHost) => {
    const { window } = await setup();
    const userVariant = mode === "healthy" ? "zh-hans" : "zh-hant";
    window.mw = {
        config: { get: (key) => ({ wgUserLanguage: "zh", wgUserVariant: userVariant })[key] },
        loader: { getState: () => null },
    };
    const official = "https://registry.ipe.wiki/registry.v2.json";
    const custom = "https://custom.example/registry.json";
    const probeKey = "AnnTools-ipeNext:registry-reachability:v1";
    const request = vi.fn((url) => {
        if (url === coreManifestUrl) {
            return Promise.resolve(coreManifest());
        }
        return Promise.resolve(mode === "healthy" ? healthyRegistry() : { ok: false, status: 503 });
    });
    window.fetch = request;
    if (mode === "offline-cached") {
        // 模拟刷新：上一页已记住不可达，市场另有之前缓存的索引。
        window.localStorage.setItem(probeKey, JSON.stringify({ reachable: false, expiresAt: Date.now() + 60_000 }));
    }
    window.eval(await gadget("inpageedit-next"));

    for (const host of ["cdn", "fastly", "testingcf"]) {
        await vi.waitFor(() => expect(new URL(window.document.scripts[0].src).host).toBe(`${host}.jsdelivr.net`));
        if (host === coreHost) {
            break;
        }
        window.document.scripts[0].dispatchEvent(new window.Event("error"));
    }

    const defaults = new Map();
    const preferences = { setDefaults: vi.fn((key, value) => defaults.set(key, value)) };
    // Core 执行模块时（script load 事件之前）就会初始化市场。即使缓存索引可读，文件仍取实际镜像。
    Reflect.apply(window.__IPE_MODULES__[0].apply, undefined, [{ preferences }]);
    const userMirror = mode === "custom" ? custom : undefined;
    const effectiveIndex = userMirror ?? defaults.get("market")?.registryMirror ?? official;
    const expectedMirror = `https://${coreHost}.jsdelivr.net/gh/inpageedit/plugin-registry@dist/registry.v2.json`;
    const expectedIndex = userMirror ?? (mode === "healthy" ? official : expectedMirror);
    expect(effectiveIndex).toBe(expectedIndex);
    const base = new URL("./plugins/", effectiveIndex);
    expect(new URL("example/index.mjs", base).href).toBe(new URL("./plugins/example/index.mjs", expectedIndex).href);
    expect(new URL("example/style.css", base).href).toBe(new URL("./plugins/example/style.css", expectedIndex).href);
    expect(defaults.get("marketPlugins")).toEqual({ [`${official}#page-action-quick-edit`]: {} });
    expect(defaults.get("i18n")).toEqual({ language: userVariant });
    expect(request).toHaveBeenCalledTimes(mode === "offline-cached" ? 1 : 2);
    if (mode !== "offline-cached") {
        expect(request).toHaveBeenCalledWith(official, { cache: "no-store", signal: expect.any(window.AbortSignal) });
        expect(JSON.parse(window.localStorage.getItem(probeKey)).reachable).toBe(mode === "healthy");
    }
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
});

test.each([
    ["fresh", "1.2.2", false],
    ["expired", "1.2.3", true],
    ["unavailable", "1.2.2", true],
    ["prerelease", "1.2.2", true],
])("IPE-N only refreshes expired version metadata and preserves stable fallback (%s)", async (mode, version, queried) => {
    const { window } = await setup();
    window.mw = { loader: { getState: () => null } };
    const cached = JSON.stringify({ version: "1.2.2", expiresAt: Date.now() + (mode === "fresh" ? 60_000 : -1) });
    window.localStorage.setItem(coreVersionKey, cached);
    window.fetch = vi.fn((url) => {
        if (url !== coreManifestUrl) {
            return Promise.resolve(healthyRegistry());
        }
        if (mode === "unavailable") {
            return Promise.reject(new Error("offline"));
        }
        return Promise.resolve(coreManifest(mode === "prerelease" ? "1.2.4-canary.0" : "1.2.3"));
    });
    window.eval(await gadget("inpageedit-next"));

    await vi.waitFor(() => expect(window.document.scripts[0]?.src).toBe(
        `https://cdn.jsdelivr.net/npm/@inpageedit/core@${version}/dist/index.js`,
    ));
    expect(window.fetch.mock.calls.some(([url]) => url === coreManifestUrl)).toBe(queried);
    const saved = window.localStorage.getItem(coreVersionKey);
    if (mode === "expired") {
        expect(JSON.parse(saved)).toMatchObject({ version });
        expect(JSON.parse(saved).expiresAt - Date.now()).toBeGreaterThan(14 * 60_000);
    } else {
        expect(saved).toBe(cached);
    }
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
});

test("IPE-N rejects a prerelease from npm without prior metadata and never loads a module", async () => {
    const { window } = await setup();
    window.mw = { loader: { getState: () => null } };
    const reportError = vi.spyOn(window.console, "error").mockImplementation(() => {});
    window.fetch = vi.fn((url) => Promise.resolve(url === coreManifestUrl ? coreManifest("1.2.4-canary.0") : healthyRegistry()));
    await window.eval(await gadget("inpageedit-next"));

    expect(reportError).toHaveBeenCalledOnce();
    expect(window.document.scripts).toHaveLength(0);
    expect(window.__IPE_MODULES__).toBeUndefined();
    expect(window.localStorage.getItem(coreVersionKey)).toBeNull();
});

test("IPE-N aborts stalled npm metadata and uses the last stable version", async () => {
    const { window } = await setup();
    window.mw = { loader: { getState: () => null } };
    window.localStorage.setItem(coreVersionKey, JSON.stringify({ version: "1.2.2", expiresAt: 0 }));
    const timers = [];
    window.setTimeout = vi.fn((onTimeout) => timers.push(onTimeout));
    window.clearTimeout = vi.fn();
    window.fetch = vi.fn((url, { signal }) => {
        if (url !== coreManifestUrl) {
            return Promise.resolve(healthyRegistry());
        }
        return new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
    });
    window.eval(await gadget("inpageedit-next"));

    expect(window.setTimeout).toHaveBeenNthCalledWith(2, expect.any(Function), 2000);
    timers[1]();
    await vi.waitFor(() => expect(window.document.scripts[0]?.src).toBe(
        "https://cdn.jsdelivr.net/npm/@inpageedit/core@1.2.2/dist/index.js",
    ));
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
});

test("a stalled download aborts before the next source starts", async () => {
    const { window, library } = await setup();
    const urls = ["https://cdn.jsdelivr.net/primary", "https://fastly.jsdelivr.net/fallback"];
    const timers = [];
    window.setTimeout = vi.fn((onTimeout) => timers.push(onTimeout));
    window.clearTimeout = vi.fn();
    const request = vi.fn()
        .mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }))
        .mockImplementationOnce(() => {
            expect(request.mock.calls[0][1].signal.aborted).toBe(true);
            return Promise.resolve({ ok: true, text: () => Promise.resolve("success") });
        });
    window.fetch = request;
    const loading = library.loadFirst(urls, (url) => library.getCachedCode(url));
    expect(request).toHaveBeenCalledTimes(1);
    expect(window.setTimeout).toHaveBeenLastCalledWith(expect.any(Function), 8000);
    timers[0]();
    await expect(loading).resolves.toBe("success");
    expect(request.mock.calls.map(([url]) => url)).toEqual(urls);
});

test("a cached script can use a longer download timeout", async () => {
    const { window, library } = await setup();
    window.setTimeout = vi.fn(() => 1);
    window.clearTimeout = vi.fn();
    window.fetch = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("/* ECharts */") });
    const loaded = library.injectCachedCode("https://cdn.jsdelivr.net/echarts.js", "script", 15000);
    await vi.waitFor(() => expect(window.document.scripts).toHaveLength(1));
    expect(window.setTimeout).toHaveBeenCalledWith(expect.any(Function), 15000);
    expect(window.clearTimeout).toHaveBeenCalledWith(1);
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
    await expect(loaded).resolves.toBeUndefined();
});

test("concurrent cache misses share one download", async () => {
    const { window, library, storage } = await setup();
    const { promise, resolve } = Promise.withResolvers();
    const request = vi.fn(() => promise);
    window.fetch = request;
    const url = "https://cdn.jsdelivr.net/example";
    const first = library.getCachedCode(url);
    const second = library.getCachedCode(url);
    expect(request).toHaveBeenCalledTimes(1);
    resolve({ ok: true, text: () => Promise.resolve("success") });
    await expect(Promise.all([first, second])).resolves.toEqual(["success", "success"]);
    expect(storage.size).toBe(1);
});

test("Prism retries a failed configuration without executing Wikiparser again", async () => {
    const { window, library } = await setup();
    const $ = jQueryFactory(window);
    let parse;
    const highlightElement = vi.fn();
    Object.assign(window, {
        $: (v) => typeof v === "function" ? v() : $(v),
        Prism: { hooks: { add: vi.fn() }, highlightElement },
        mw: {
            config: { get: () => "" },
            hook: () => ({ add: (fn) => {
                parse = fn;
            } }),
            loader: { using: vi.fn().mockResolvedValue(undefined) },
        },
    });
    const log = vi.spyOn(window.console, "error").mockImplementation(() => {});
    const { promise, resolve } = Promise.withResolvers();
    const fetchConfig = vi.fn().mockReturnValueOnce(promise)
        .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ site: "test wiki" }) });
    window.fetch = fetchConfig;
    library.loadFirst = vi.fn(() => {
        window.Parser = {};
        return Promise.resolve();
    });
    window.eval(await gadget("prism"));
    const content = $("<div><pre lang='wiki'>[[Test]]</pre></div>");
    const first = parse(content);
    await vi.waitFor(() => expect(fetchConfig).toHaveBeenCalledTimes(1));
    const second = parse($("<div><pre lang='wiki'>[[Another]]</pre></div>"));
    expect(highlightElement).not.toHaveBeenCalled();
    resolve({ ok: false, status: 503 });
    await Promise.all([first, second]);
    expect(highlightElement).not.toHaveBeenCalled();
    await parse(content);
    expect(window.Parser.config).toEqual({ site: "test wiki" });
    expect(library.loadFirst).toHaveBeenCalledTimes(1);
    expect(highlightElement).toHaveBeenCalledOnce();
    log.mockRestore();
});

test.each([false, true])("Mermaid keeps the primary CDN and falls back only on failure (%s)", async (failPrimary) => {
    const { window, storage } = await setup();
    const $ = jQueryFactory(window);
    let renderContent;
    window.mw = { hook: () => ({ add: (fn) => {
        renderContent = fn;
    } }) };
    window.matchMedia = () => ({ matches: false, addEventListener: vi.fn() });
    window.mermaid = {
        initialize: vi.fn(),
        render: vi.fn().mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }),
    };
    const request = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("/* Mermaid */") });
    if (failPrimary) {
        request.mockResolvedValueOnce({ ok: false, status: 503 });
    }
    window.fetch = request;
    window.eval(await readFile(new URL("../../widgets/zh/Mermaid/script.js", import.meta.url), "utf8"));
    window.RLQ[0][1]();
    const content = $('<div><pre class="mermaid">graph TD; A-->B</pre></div>');
    const rendered = renderContent(content);
    const primary = "https://testingcf.jsdelivr.net/npm/mermaid@13.0.0/dist/mermaid.min.js";
    const fallback = "https://cdn.jsdelivr.net/npm/mermaid@13.0.0/dist/mermaid.min.js";
    await vi.waitFor(() => expect(window.document.scripts).toHaveLength(1));
    window.document.scripts[0].dispatchEvent(new window.Event("load"));
    await rendered;
    expect(request.mock.calls.map(([url]) => url)).toEqual(failPrimary ? [primary, fallback] : [primary]);
    expect(content.find("pre").attr("data-mermaid-status")).toBe("done");
    expect(storage.get(`AnnTools-libCachedCode:v2:${failPrimary ? fallback : primary}`)).toEqual({
        code: "/* Mermaid */",
        fetchedAt: expect.any(Number),
    });
});
