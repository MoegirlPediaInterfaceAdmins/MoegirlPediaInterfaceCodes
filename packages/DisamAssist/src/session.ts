import type { Client, Page } from "./api.ts";
import type { Preferences } from "./preferences.ts";
import type { SaveQueue } from "./queue.ts";
import { extractContext, extractLinkToPage, removeLink, replaceLink } from "./wikitext.ts";
import type { Link } from "./wikitext.ts";

interface Change {
    page: Page;
    steps: { before: string; link: Link; summary: string }[];
}

const changed = ({ page, steps }: Change) => page.content !== steps[0].before;

export class Session {
    readonly controller = new AbortController();
    readonly history: Change[] = [];
    readonly displayed = new Set<string>();
    readonly remaining: string[] = [];
    readonly cache = new Map<string, Page>();
    targets = new Set<string>();
    current: { page: Page; link: Link } | null = null;
    loading = false;
    failed = false;
    failedPage: string | null = null;
    limited = true;

    constructor(
        readonly target: string,
        readonly cfg: Preferences,
        readonly api: Client,
        readonly queue: SaveQueue,
        readonly report: (error: unknown) => void,
    ) {}

    get context() {
        return this.current ? extractContext(this.current.page.content, this.current.link, this.cfg.radius) : [];
    }

    get hasChanges() {
        return this.history.some(changed);
    }

    get stored() {
        // 只统计已完成检查且发生更改的页面。
        return this.history.filter((item) => item.page !== this.current?.page && changed(item)).length;
    }

    private commit(change: Change) {
        if (changed(change)) {
            // 同一去向只列一次
            const summaries = new Set(change.steps.map((step) => step.summary));
            this.queue.enqueue(change.page, `[[${this.target}]] → ${[...summaries].join("、")}`, this.limited);
        }
    }

    close() {
        this.controller.abort();
        for (const change of this.history.splice(0)) {
            this.commit(change);
        }
    }

    // 预取链接队列中的下一批页面。等待当前批次时不再重复请求。
    private async loadBatch() {
        const batch = this.remaining.slice(0, Math.max(1, this.cfg.queryTitleLimit));
        const pages = await this.api.loadPagesBatch(batch);
        for (const [title, page] of pages) {
            this.cache.set(title, page);
        }
    }

    private prefetch: Promise<void> | null = null;

    private isCancelled() {
        return this.controller.signal.aborted;
    }

    private async prefetchBatch() {
        try {
            await this.loadBatch();
        } catch (error) {
            mw.log.warn("[DisamAssist] prefetch failed:", error);
        }
    }

    async nextPage() {
        this.loading = true;
        this.failed = false;
        this.failedPage = null;
        const { signal } = this.controller;
        try {
            while (!signal.aborted && !this.current) {
                if (!this.remaining.length) {
                    // 已排队保存的页面这一轮不再重复处理：其编辑尚未落盘，
                    // 入链列表里它仍指向消歧义页，重复处理会排出第二次编辑并造成编辑冲突
                    const excluded = new Set(this.queue.pending);
                    const { titles, targets } = await this.api.getBacklinks(this.target, signal);
                    if (this.isCancelled()) {
                        return;
                    }
                    this.targets = targets;
                    for (const title of titles) {
                        if (!this.displayed.has(title) && !excluded.has(title)) {
                            this.remaining.push(title);
                        }
                    }
                    if (!this.remaining.length) {
                        return;
                    }
                }
                if (this.prefetch) {
                    await this.prefetch;
                    this.prefetch = null;
                }
                if (this.isCancelled()) {
                    return;
                }
                if (!this.cache.has(this.remaining[0])) {
                    try {
                        await this.loadBatch();
                    } catch (error) {
                        // 批量读取失败时仅允许跳过队首页面，不丢弃同批其他页面。
                        if (!this.isCancelled()) {
                            this.failedPage = this.remaining[0];
                        }
                        throw error;
                    }
                }
                if (this.isCancelled()) {
                    return;
                }
                const title = this.remaining[0];
                this.remaining.shift();
                this.displayed.add(title);
                const page = this.cache.get(title);
                // 从缓存中取出当前页面，确保只消费一次
                this.cache.delete(title);
                if (!this.cache.size && this.remaining.length) {
                    this.prefetch = this.prefetchBatch();
                }
                if (page && !(this.cfg.skipRedirects && page.redirect)) {
                    const link = extractLinkToPage(page.content, 0, this.targets);
                    if (link) {
                        this.current = { page, link };
                        return;
                    }
                }
            }
        } catch (error) {
            if (!signal.aborted) {
                this.failed = true;
                this.report(error);
            }
        } finally {
            this.loading = false;
        }
    }

    async skipFailedPage() {
        const title = this.failedPage;
        if (!title || !this.failed || this.loading || this.isCancelled() || this.remaining[0] !== title) {
            return;
        }
        this.remaining.shift();
        this.displayed.add(title);
        await this.nextPage();
    }

    // null 表示移除内链，undefined 表示跳过。
    choose(title?: string | null) {
        if (!this.current || this.controller.signal.aborted) {
            return;
        }
        const { page, link } = this.current;
        if (title === null && page.redirect) {
            return;
        }
        const before = page.content;
        if (title !== undefined) {
            // 目标就是消歧义页本身时无需改写链接，仍允许复原这次选择。
            if (title !== this.target) {
                page.content = title === null ? removeLink(before, link) : replaceLink(before, title, link, page.redirect);
            }
            let change = this.history[this.history.length - 1] as Change | undefined;
            if (change?.page !== page) {
                change = { page, steps: [] };
                this.history.push(change);
            }
            // 保存坐标快照，避免后续更新当前链接位置时污染撤销记录
            change.steps.push({ before, link, summary: title === null ? "-" : `[[${title}]]` });
        }
        const next = extractLinkToPage(page.content, link.end + page.content.length - before.length, this.targets);
        this.current = next ? { page, link: next } : null;
        if (!next) {
            if (this.history.length > this.cfg.historySize) {
                const oldest = this.history.shift();
                if (oldest) {
                    this.commit(oldest);
                }
            }
            void this.nextPage();
        }
    }

    undo() {
        if (this.loading) {
            return;
        }
        const change = this.history[this.history.length - 1] as Change | undefined;
        const step = change?.steps.pop();
        if (!change || !step) {
            return;
        }
        if (this.current && this.current.page !== change.page) {
            const { page } = this.current;
            this.cache.set(page.title, page);
            this.remaining.unshift(page.title);
        }
        change.page.content = step.before;
        this.current = { page: change.page, link: step.link };
        this.failed = false;
        this.failedPage = null;
        if (!change.steps.length) {
            this.history.pop();
        }
    }
}
