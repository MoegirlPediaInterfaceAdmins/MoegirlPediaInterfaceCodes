import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const source = await readFile(new URL("../../widgets/zh/BatchUpload/script.js", import.meta.url), "utf8");
let window;
const success = { upload: { result: "Success" } };
const limited = { error: { code: "ratelimited", info: "Please wait" } };

const loadWidget = async () => {
    const { window: testWindow } = new JSDOM('<div id="mw-content-text"></div>', {
        runScripts: "outside-only",
        url: "https://commons.moegirl.org.cn/",
    });
    window = testWindow;
    const $ = jQueryFactory(window);
    const reject = (...args) => $.Deferred().reject(...args).promise();
    const resolve = (value) => $.Deferred().resolve(value).promise();
    const upload = vi.fn(() => resolve(success));
    const postWithToken = vi.fn(() => resolve(success));
    const createMwApp = vi.fn(() => ({ component: () => {}, mount: () => {} }));
    Object.assign(window, {
        $,
        wgULS: (hans) => hans,
        mw: {
            Api: class {
                get = vi.fn().mockResolvedValue({ query: { allmessages: [{ content: "* Copyright" }] } });
                upload = upload;
                postWithToken = postWithToken;
            },
            config: { get: (name) => ({ wgPageName: "MediaWiki:BatchUpload", wgUserGroups: ["user"] })[name] },
            loader: {
                getState: () => "ready",
                using: (_modules, ready) => ready((name) => name === "vue" ? { createMwApp } : {}),
            },
            user: { getRights: () => ["upload"] },
            util: { addCSS: () => {} },
        },
    });
    window.eval(source);
    await window.RLQ[0][1]();
    const { data, methods } = createMwApp.mock.calls[0][0];
    vi.useFakeTimers();
    testWindow.Date = Date;
    testWindow.setTimeout = (fn, delay) => setTimeout(fn, delay);
    const app = { ...data(), ...methods };
    const payload = (body = new window.File(["content"], "Example.png"), fileName = "Example.png") => ({
        item: { status: "running", message: "" },
        body,
        fileName,
        comment: "test",
        pageContent: "description",
    });
    return { app, upload, postWithToken, reject, resolve, payload };
};

afterEach(() => {
    vi.useRealTimers();
    window?.close();
});

it("retries local uploads on explicit rate limits with exponential delays", async () => {
    const { app, upload, reject, resolve, payload } = await loadWidget();
    upload.mockImplementationOnce(() => reject("ratelimited", limited))
        .mockImplementationOnce(() => resolve(limited));
    const data = payload();
    const pending = app.uploadSingleToCommons(data);
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(data.item.message).toContain("自动重试");
    expect(data.item.status).toBe("running");
    await vi.advanceTimersByTimeAsync(4999);
    expect(upload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(upload).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(9999);
    expect(upload).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual(success);
    expect(upload).toHaveBeenCalledTimes(3);
    expect(upload.mock.calls[2]).toEqual(upload.mock.calls[0]);
});

it("recognizes ratelimited within an error message and honors a shared Retry-After without throttling later uploads", async () => {
    const { app, postWithToken, reject, payload } = await loadWidget();
    postWithToken.mockImplementationOnce(() => reject("http", {
        error: { code: "uploadfailed", info: "Upload rejected: ratelimited" },
        xhr: { status: 429, getResponseHeader: () => "30" },
    }));
    const first = app.uploadSingleToCommons(payload("https://example.com/a.png"));
    await vi.advanceTimersByTimeAsync(0);
    const second = app.uploadSingleToCommons(payload("https://example.com/b.png", "Other.png"));
    await vi.advanceTimersByTimeAsync(29999);
    expect(postWithToken).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(Promise.all([first, second])).resolves.toEqual([success, success]);
    expect(postWithToken).toHaveBeenCalledTimes(3);
    await expect(app.uploadSingleToCommons(payload("https://example.com/c.png", "After.png"))).resolves.toEqual(success);
    expect(postWithToken).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
});

it("retries the same filekey when confirming an upload warning", async () => {
    const { app, upload, postWithToken, resolve, reject, payload } = await loadWidget();
    upload.mockImplementationOnce(() => resolve({ upload: { result: "Warning", warnings: { "was-deleted": true }, filekey: "stash" } }));
    postWithToken.mockImplementationOnce(() => reject("ratelimited", limited));
    const pending = app.uploadSingleToCommons(payload());
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toEqual(success);
    expect(upload).toHaveBeenCalledOnce();
    expect(postWithToken).toHaveBeenCalledTimes(2);
    expect(postWithToken.mock.calls[1]).toEqual(postWithToken.mock.calls[0]);
    expect(postWithToken.mock.calls[1][1]).toMatchObject({ filekey: "stash", ignorewarnings: 1 });
});

it.each(["permissiondenied", "http", "badtoken", "ratelimit"])("does not retry non-rate-limit failure %s", async (code) => {
    const { app, upload, reject, payload } = await loadWidget();
    upload.mockImplementationOnce(() => reject(code));
    await expect(app.uploadSingleToCommons(payload())).rejects.toBe(code);
    expect(upload).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
});

it("does not retry a bare HTTP 429 without ratelimited in the error", async () => {
    const { app, upload, reject, payload } = await loadWidget();
    upload.mockImplementationOnce(() => reject("http", { xhr: { status: 429, statusText: "Too Many Requests" } }));
    await expect(app.uploadSingleToCommons(payload())).rejects.toBe("[HTTP 429] Too Many Requests");
    expect(upload).toHaveBeenCalledOnce();
});

it("reports failure after five retries if the limit persists", async () => {
    const { app, upload, reject, payload } = await loadWidget();
    upload.mockImplementation(() => reject("ratelimited", limited));
    const pending = expect(app.uploadSingleToCommons(payload())).rejects.toContain("已达自动重试上限");
    await vi.advanceTimersByTimeAsync(155000);
    await pending;
    expect(upload).toHaveBeenCalledTimes(6);
});
