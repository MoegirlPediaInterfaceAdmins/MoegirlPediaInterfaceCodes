import type { Preferences } from "./preferences.ts";
import { removeDisam } from "./wikitext.ts";

export interface Page {
    title: string;
    content: string;
    redirect: boolean;
    baseRevId: number | undefined;
    startTimeStamp: string;
}

interface Backlinks {
    query: { backlinks: { title: string; redirlinks?: { title: string }[] }[] };
    "continue"?: { blcontinue: string; "continue": string };
}

interface Revisions {
    curtimestamp: string;
    query: { pages: {
        title: string;
        redirect?: boolean;
        revisions?: { revid?: number; content?: string }[];
    }[]; };
}

export const createApi = (api: mw.Api, cfg: Preferences) => {
    // 建立语言变体查找表，最多并发四个转换请求。
    const variants = async (targets: Set<string>, signal: AbortSignal) => {
        const requests = [...targets].flatMap((text) =>
            ["zh-hans", "zh-hant", "zh-cn", "zh-tw", "zh-hk"].map((variant) => ({ text, variant })));
        const worker = async () => {
            while (!signal.aborted) {
                const request = requests.pop();
                if (!request) {
                    return;
                }
                try {
                    const { parse } = await api.post({
                        action: "parse",
                        ...request,
                        prop: "text",
                        formatversion: 2,
                    }) as { parse: { text: string } };
                    const converted = new DOMParser().parseFromString(parse.text, "text/html").body.textContent.trim();
                    if (converted) {
                        targets.add(converted);
                    }
                } catch {
                    // 单个变体转换失败时仍可匹配原始标题和其他变体。
                }
            }
        };
        await Promise.all(Array.from({ length: 4 }, worker));
    };

    const getBacklinks = async (target: string, signal: AbortSignal) => {
        const titles = new Set<string>();
        const targets = new Set([target]);
        let continuation: Backlinks["continue"];
        try {
            do {
                // 合并分页结果，同时收集重定向页的入链。
                const result: Backlinks = await api.post({
                    action: "query",
                    list: "backlinks",
                    bltitle: target,
                    blredirect: true,
                    bllimit: cfg.backlinkLimit,
                    blnamespace: cfg.targetNamespaces.join("|"),
                    formatversion: 2,
                    ...continuation,
                }) as Backlinks;
                for (const { title, redirlinks } of result.query.backlinks) {
                    titles.add(title);
                    if (redirlinks) {
                        if (removeDisam(title) !== target) {
                            targets.add(title);
                        }
                        for (const link of redirlinks) {
                            titles.add(link.title);
                        }
                    }
                }
                continuation = result.continue;
            } while (continuation?.blcontinue && !signal.aborted);
        } catch (code) {
            throw new Error(wgULS("无法获取反向链接：", "無法取得反向連結：") + String(code), { cause: code });
        }
        await variants(targets, signal);
        return { titles, targets };
    };

    const fetchRedirects = async (titles: string[], signal: AbortSignal) => {
        const redirects = new Map<string, string>();
        const size = Math.max(1, cfg.redirectTitleLimit);
        for (let i = 0; i < titles.length && !signal.aborted; i += size) {
            try {
                const { query } = await api.post({
                    action: "query",
                    titles: titles.slice(i, i + size).join("|"),
                    redirects: true,
                    formatversion: 2,
                }) as { query: { redirects?: { from: string; to: string }[] } };
                for (const { from, to } of query.redirects ?? []) {
                    redirects.set(from, to);
                }
            } catch (code) {
                throw new Error(wgULS("无法获取重定向：", "無法取得重新導向：") + String(code), { cause: code });
            }
        }
        return redirects;
    };

    // 批量加载多个页面，保留实际读取的版本和查询时间。
    const loadPagesBatch = async (titles: string[]) => {
        try {
            const { query, curtimestamp } = await api.post({
                action: "query",
                titles: titles.join("|"),
                prop: "revisions",
                rvprop: "ids|content",
                curtimestamp: 1,
                formatversion: 2,
            }) as Revisions;
            const pages = new Map<string, Page>();
            for (const { title, revisions, redirect } of query.pages) {
                const revision = revisions?.[0];
                const content = revision?.content ?? "";
                pages.set(title, {
                    title,
                    content,
                    redirect: Boolean(redirect) || /^\s*#(REDIRECT|重定向)\s*\[\[/i.test(content),
                    baseRevId: revision?.revid,
                    startTimeStamp: curtimestamp,
                });
            }
            return pages;
        } catch (code) {
            throw new Error(`${wgULS("无法加载", "無法載入")} ${titles.join("、")}：${String(code)}`, { cause: code });
        }
    };

    // 工具的编辑一律标记为小编辑 + 机器人编辑。
    const savePage = async (page: Page, summary: string) => {
        if (!page.baseRevId || !Number.isSafeInteger(page.baseRevId) || page.baseRevId <= 0) {
            throw new Error(wgULS("无法读取页面版本：", "無法讀取頁面版本：") + page.title);
        }
        try {
            await api.postWithToken("csrf", {
                action: "edit",
                title: page.title,
                text: page.content,
                baserevid: page.baseRevId,
                starttimestamp: page.startTimeStamp,
                summary,
                watchlist: cfg.watch,
                minor: true,
                bot: true,
                tags: "Automation tool|DisamAssist",
                formatversion: 2,
            });
        } catch (code) {
            throw new Error(`${wgULS("无法提交编辑到", "無法提交編輯到")} ${page.title}：${String(code)}`, { cause: code });
        }
    };
    return { getBacklinks, fetchRedirects, loadPagesBatch, savePage };
};

export type Client = ReturnType<typeof createApi>;
