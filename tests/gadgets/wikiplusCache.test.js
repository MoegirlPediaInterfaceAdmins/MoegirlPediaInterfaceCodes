import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { expect, onTestFinished, test, vi } from "vitest";

const gadget = (name) => readFile(new URL(`../../src/gadgets/${name}/Gadget-${name}.js`, import.meta.url), "utf8");
const day = 24 * 60 * 60 * 1000;
const url = "https://npm.elemecdn.com/wikiplus-core@latest";
const key = `AnnTools-libCachedCode:v2:${url}`;
const ok = (code) => ({ ok: true, text: () => Promise.resolve(code) });

const setup = async () => {
    const { window } = new JSDOM("", { url: "https://example.test/", runScripts: "outside-only" });
    onTestFinished(() => window.close());
    const clock = vi.spyOn(window.Date, "now").mockReturnValue(0);
    window.moment = () => ({ add: (days) => ({ valueOf: () => window.Date.now() + days * day }) });
    const [storage, library, wikiplus] = await Promise.all(["LocalObjectStorage", "libCachedCode", "Wikiplus"].map(gadget));
    window.eval(storage);
    window.URL.createObjectURL = vi.fn(() => "blob:https://example.test/wikiplus");
    window.URL.revokeObjectURL = vi.fn();
    window.mw = { config: { get: () => "vector-2022" } };
    window.fetch = vi.fn();
    const revalidated = new window.LocalObjectStorage("AnnTools-libCachedCode");
    const legacy = new window.LocalObjectStorage("AnnTools-libCachedCode", { expires: [30, "days"] });
    const atDay = (days) => clock.mockReturnValue(days * day);
    const openPage = async () => {
        window.document.head.replaceChildren();
        window.URL.createObjectURL.mockClear();
        window.eval(library);
        const loaded = window.eval(wikiplus);
        await vi.waitFor(() => expect(window.document.scripts).toHaveLength(1));
        expect(window.URL.createObjectURL).toHaveBeenCalledOnce();
        const [blob] = window.URL.createObjectURL.mock.calls[0];
        const code = await new Promise((resolve, reject) => {
            const reader = new window.FileReader();
            reader.addEventListener("load", () => resolve(reader.result));
            reader.addEventListener("error", () => reject(reader.error));
            reader.readAsText(blob);
        });
        window.document.scripts[0].dispatchEvent(new window.Event("load"));
        await loaded;
        return code;
    };
    return { window, atDay, openPage, revalidated, legacy };
};

test("Wikiplus serves its cached version without waiting for the day-30 refresh", async () => {
    const { window, atDay, openPage, revalidated } = await setup();
    const refresh = Promise.withResolvers();
    window.fetch.mockResolvedValueOnce(ok("old")).mockReturnValueOnce(refresh.promise);
    expect(await openPage()).toBe("old");
    atDay(20);
    expect(await openPage()).toBe("old");
    expect(window.fetch).toHaveBeenCalledTimes(1);
    expect(revalidated.getItem(key)).toEqual({ code: "old", fetchedAt: 0 });
    atDay(30);
    expect(await openPage()).toBe("old");
    expect(window.fetch).toHaveBeenNthCalledWith(2, url, { cache: "no-cache", signal: expect.any(window.AbortSignal) });
    expect(revalidated.getItem(key)).toEqual({ code: "old", fetchedAt: 0 });
    expect(await window.libCachedCode.getCachedCode(url)).toBe("old");
    expect(window.fetch).toHaveBeenCalledTimes(2);
    refresh.resolve(ok("new"));
    await vi.waitFor(() => expect(revalidated.getItem(key)).toEqual({ code: "new", fetchedAt: 30 * day }));
    expect(window.URL.createObjectURL).toHaveBeenCalledOnce();
    expect(await window.libCachedCode.getCachedCode(url)).toBe("old");
    expect(await openPage()).toBe("new");
    expect(window.fetch).toHaveBeenCalledTimes(2);
});

test("failed refreshes preserve the code and download date, and retry on the next page", async () => {
    const { window, atDay, openPage, revalidated } = await setup();
    revalidated.setItem(key, { code: "old", fetchedAt: 0 });
    atDay(30);
    window.fetch.mockResolvedValueOnce({ ok: false, status: 503 })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.reject(new Error("body interrupted")) })
        .mockResolvedValueOnce(ok("")).mockResolvedValueOnce(ok("new"));
    expect(await openPage()).toBe("old");
    expect(await openPage()).toBe("old");
    expect(await openPage()).toBe("old");
    expect(revalidated.getItem(key)).toEqual({ code: "old", fetchedAt: 0 });
    expect(await openPage()).toBe("old");
    await vi.waitFor(() => expect(revalidated.getItem(key)).toEqual({ code: "new", fetchedAt: 30 * day }));
    expect(await openPage()).toBe("new");
    expect(window.fetch).toHaveBeenCalledTimes(4);
});

test("after the grace period, callers wait for one refresh and only use stale code on error", async () => {
    const { window, atDay, openPage, revalidated } = await setup();
    revalidated.setItem(key, { code: "old", fetchedAt: 0 });
    atDay(37);
    const refresh = Promise.withResolvers();
    window.fetch.mockReturnValueOnce(refresh.promise).mockRejectedValueOnce(new Error("offline"));
    const page = openPage();
    await vi.waitFor(() => expect(window.fetch).toHaveBeenCalledOnce());
    const second = window.libCachedCode.getCachedCode(url);
    expect(window.document.scripts).toHaveLength(0);
    expect(window.fetch).toHaveBeenCalledOnce();
    refresh.resolve(ok("new"));
    expect(await second).toBe("new");
    expect(await page).toBe("new");
    expect(revalidated.getItem(key)).toEqual({ code: "new", fetchedAt: 37 * day });
    atDay(74);
    expect(await openPage()).toBe("new");
    expect(revalidated.getItem(key)).toEqual({ code: "new", fetchedAt: 37 * day });
});

test("an empty cached bundle is not used while refreshing", async () => {
    const { window, atDay, openPage, revalidated } = await setup();
    revalidated.setItem(key, { code: " ", fetchedAt: 0 });
    atDay(30);
    const refresh = Promise.withResolvers();
    window.fetch.mockReturnValueOnce(refresh.promise);
    const page = openPage();
    await vi.waitFor(() => expect(window.fetch).toHaveBeenCalledOnce());
    expect(window.document.scripts).toHaveLength(0);
    refresh.resolve(ok("new"));
    expect(await page).toBe("new");
});

test("legacy Wikiplus records trigger a refresh without extending the old cache on failure", async () => {
    const { window, atDay, openPage, legacy, revalidated } = await setup();
    legacy.setItem(key, { code: "legacy" });
    atDay(20);
    window.fetch.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(ok("new"));
    expect(await openPage()).toBe("legacy");
    expect(revalidated.getItem(key)).toEqual({ code: "legacy" });
    expect(await openPage()).toBe("new");
    expect(revalidated.getItem(key)).toEqual({ code: "new", fetchedAt: 20 * day });
    expect(revalidated.getAllKeys()).toEqual([key]);
    expect(window.localStorage).toHaveLength(1);
});

test("opt-in revalidation deduplicates requests without changing the default cache policy", async () => {
    const { window, atDay, legacy } = await setup();
    const pinnedUrl = "https://cdn.jsdelivr.net/npm/example@1.2.3";
    legacy.setItem(`AnnTools-libCachedCode:v2:${pinnedUrl}`, { code: "legacy" });
    atDay(20);
    window.fetch.mockResolvedValue(ok("new"));
    const source = await gadget("libCachedCode");
    window.eval(source);
    const { getCachedCode } = window.libCachedCode;
    const options = { revalidateAfterMs: 30 * day };
    expect(await Promise.all([
        getCachedCode(url, undefined, options),
        getCachedCode(url, undefined, options),
        getCachedCode(pinnedUrl),
    ])).toEqual(["new", "new", "legacy"]);
    atDay(40);
    expect(await getCachedCode(pinnedUrl)).toBe("legacy");
    expect(await getCachedCode(url)).toBe("new");
    expect(window.fetch).toHaveBeenCalledOnce();
});

test("failed in-place storage writes preserve the old bundle and its original expiry", async () => {
    const { window, atDay, openPage, legacy, revalidated } = await setup();
    legacy.setItem(key, { code: "legacy" });
    const physicalKey = window.localStorage.key(0);
    const oldRecord = window.localStorage.getItem(physicalKey);
    const printError = vi.spyOn(window.console, "error").mockImplementation(() => {});
    const write = vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(() => {
        throw new window.DOMException("Quota exceeded", "QuotaExceededError");
    });

    atDay(20);
    window.fetch.mockResolvedValueOnce(ok("new")).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(ok("new"));
    expect(await openPage()).toBe("new");
    expect(write).toHaveBeenCalledExactlyOnceWith(physicalKey, 'JSON|{"code":"new","fetchedAt":1728000000}');
    expect(printError).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(physicalKey)).toBe(oldRecord);
    expect(await openPage()).toBe("legacy");

    write.mockRestore();
    expect(await openPage()).toBe("new");
    expect(revalidated.getItem(key)).toEqual({ code: "new", fetchedAt: 20 * day });
    expect(window.localStorage).toHaveLength(1);
});
