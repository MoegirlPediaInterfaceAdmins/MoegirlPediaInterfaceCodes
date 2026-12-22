"use strict";
(() => {
    const namespace = "AnnTools-libCachedCode";
    const legacyStorage = new LocalObjectStorage(namespace, { expires: [30, "days"] });
    // 与旧缓存共用物理键，成功下载后直接覆盖；过期的复检记录仍可在 CDN 故障时回退。
    const cacheStorage = new LocalObjectStorage(namespace);
    const defaultRevalidateAfterMs = 30 * 24 * 60 * 60 * 1000;
    const staleGraceMs = 7 * 24 * 60 * 60 * 1000;
    const staleForPage = new Map();
    for (const i of Object.keys(localStorage)) { // 移除旧版本缓存
        if (i.startsWith("AnnTools-libCachedCode")) {
            localStorage.removeItem(i);
        }
    }
    const codeToUrl = (code) => {
        const blob = new Blob([code], { type: "text/plain" });
        return URL.createObjectURL(blob);
    };
    const pending = new Map();
    const fetchCode = async (url, timeoutMs, revalidate, integrity) => {
        // 只取消还未注入的下载，不能对已经插入页面的脚本强行切源。
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, { signal: controller.signal, ...revalidate ? { cache: "no-cache" } : {}, ...integrity ? { integrity } : {} });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${url}`);
            }
            // 保留 UTF-8 BOM，保证缓存字符串重新编码后与校验过的响应字节一致。
            return integrity
                ? new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(await response.arrayBuffer())
                : await response.text();
        } finally {
            clearTimeout(timeout);
        }
    };
    // 不读取旧版可能把 HTTP 错误响应写进去的缓存，只迁移 v2。
    const cacheKey = (url, integrity) => integrity
        ? `AnnTools-libCachedCode:v2:${integrity}:${url}`
        : `AnnTools-libCachedCode:v2:${url}`;
    const matchesIntegrity = async (code, integrity) => {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
        return integrity === `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
    };
    const readCachedCode = (url, timeoutMs = 8000, { revalidateAfterMs } = {}, integrity) => {
        const key = cacheKey(url, integrity);
        if (staleForPage.has(key)) {
            return Promise.resolve(staleForPage.get(key));
        }
        const { code, fetchedAt } = cacheStorage.getItem(key) || {};
        // 同 URL 已切换到复检策略时，未传选项的调用也不把它改回滑动过期。
        const ageLimit = revalidateAfterMs ?? (fetchedAt !== undefined ? defaultRevalidateAfterMs : undefined);
        const revalidate = ageLimit !== undefined;
        const now = Date.now();
        const age = Number.isFinite(fetchedAt) && fetchedAt <= now ? now - fetchedAt : Infinity;
        const hasCode = typeof code === "string";
        const usableStale = revalidate && hasCode && Boolean(code.trim());
        if (hasCode) {
            if (!revalidate) {
                legacyStorage.setItem(key, { code });
                return Promise.resolve(code);
            }
            if (age < ageLimit) {
                return Promise.resolve(code);
            }
        }
        const request = pending.get(key) ?? (async () => {
            try {
                const downloaded = await fetchCode(url, timeoutMs, revalidate, integrity);
                if (integrity && !await matchesIntegrity(downloaded, integrity)) {
                    throw new Error(`Integrity check failed: ${url}`);
                }
                if (revalidate) {
                    if (!downloaded.trim()) {
                        throw new Error(`Empty response: ${url}`);
                    }
                    cacheStorage.setItem(key, { code: downloaded, fetchedAt: Date.now() });
                } else {
                    legacyStorage.setItem(key, { code: downloaded });
                }
                return downloaded;
            } catch (error) {
                if (usableStale) {
                    return code;
                }
                throw error;
            } finally {
                pending.delete(key);
            }
        })();
        pending.set(key, request);
        if (usableStale && age < ageLimit + staleGraceMs) {
            // 本页维持已交付的版本；后台下载只更新缓存，留给下一页使用。
            staleForPage.set(key, code);
            return Promise.resolve(code);
        }
        return request;
    };
    const getCachedCode = (url, timeoutMs, options) => readCachedCode(url, timeoutMs, options);
    const getCachedCodeUrl = async (url, timeoutMs, options) => codeToUrl(await getCachedCode(url, timeoutMs, options));
    const loadScript = (url, type = "text/javascript") => new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.type = type;
        script.src = url;
        script.addEventListener("load", () => resolve(), { once: true });
        script.addEventListener("error", () => {
            script.remove();
            reject(new Error(`Failed to load script: ${url}`));
        }, { once: true });
        document.head.append(script);
    });
    const jsDelivrURLs = (primary) => {
        const { host, pathname, search, hash } = new URL(primary);
        return [primary, ...["cdn.jsdelivr.net", "fastly.jsdelivr.net", "testingcf.jsdelivr.net"]
            .filter((mirror) => mirror !== host)
            .map((mirror) => `https://${mirror}${pathname}${search}${hash}`)];
    };
    const injectScriptUrl = async (scriptUrl) => {
        try {
            await loadScript(scriptUrl);
        } finally {
            URL.revokeObjectURL(scriptUrl);
        }
    };
    const injectCachedCode = async (url, _type, timeoutMs, options) => {
        const type = _type.toLowerCase();
        if (["script", "javascript", "js"].includes(type)) {
            await injectScriptUrl(await getCachedCodeUrl(url, timeoutMs, options));
            return;
        }
        if (["css", "style"].includes(type)) {
            mw.loader.addStyleTag(await getCachedCode(url, timeoutMs, options));
            return;
        }
    };
    // 独立入口避免新微件在旧模块缓存下静默忽略完整性校验。
    const injectVerifiedScript = async (url, integrity, timeoutMs, options) => {
        if (!integrity) {
            throw new Error("Script integrity is required");
        }
        let code = await readCachedCode(url, timeoutMs, options, integrity);
        if (!await matchesIntegrity(code, integrity)) {
            const key = cacheKey(url, integrity);
            if (staleForPage.get(key) === code) {
                staleForPage.delete(key);
            }
            // 不删除校验期间在后台成功刷新的内容。
            if (cacheStorage.getItem(key)?.code === code) {
                cacheStorage.removeItem(key);
            }
            code = await readCachedCode(url, timeoutMs, options, integrity);
            if (!await matchesIntegrity(code, integrity)) {
                throw new Error(`Integrity check failed: ${url}`);
            }
        }
        await injectScriptUrl(codeToUrl(code));
    };
    // 只在一次加载明确失败后试下一源，不并行注入同一脚本。
    const loadFirst = async (urls, load = (url) => injectCachedCode(url, "script")) => {
        let lastError;
        for (const url of urls) {
            try {
                return await load(url);
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError ?? new Error("No CDN sources configured");
    };
    const batchInjectCachedCode = (urls, type) => Promise.all(urls.map((url) => injectCachedCode(url, type)));
    window.libCachedCode = {
        getCachedCode,
        getCachedCodeUrl,
        injectCachedCode,
        injectVerifiedScript,
        batchInjectCachedCode,
        jsDelivrURLs,
        loadFirst,
        loadScript,
    };
})();
