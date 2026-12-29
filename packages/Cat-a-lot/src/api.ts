import { API_TIMEOUT_MS, MAX_QUERY_TITLES } from "./constants.ts";
import { uls } from "./localization.ts";
import { asRecord, stringValue } from "./util.ts";
import { isCategoryPrefixedTitle, normalizeCatName } from "./wikitext.ts";
import type { ApiClient, CategoryTree, EditPageParams, PageWikitext } from "./types.ts";

interface ApiErrorPayload {
    code?: string;
    info?: string;
}

interface CatALotApiError extends Error {
    error?: ApiErrorPayload;
}

interface TrackedRequest {
    then(onFulfilled: (value: unknown) => void, onRejected: (...args: unknown[]) => void): unknown;
    abort(): void;
}

interface ParentCategoriesResponse {
    query?: {
        pages?: readonly {
            missing?: unknown;
            categories?: readonly { title?: string | undefined }[];
        }[];
    };
}

interface SubcategoriesResponse {
    query?: {
        categorymembers?: readonly { title?: string | undefined }[];
    };
}

interface RevisionsResponse {
    curtimestamp?: string;
    query?: {
        pages?: readonly {
            missing?: unknown;
            invalid?: unknown;
            revisions?: readonly {
                revid?: number | undefined;
                slots?: { main?: { content?: string | undefined } };
            }[];
        }[];
    };
}

interface TitleMappingEntry {
    from?: string;
    to?: string;
}

interface ConvertTitlesResponse {
    query?: {
        normalized?: readonly TitleMappingEntry[];
        converted?: readonly TitleMappingEntry[];
        redirects?: readonly TitleMappingEntry[];
    };
}

interface EditResponse {
    edit?: {
        result?: string;
        code?: string;
        info?: string;
    };
}

const asArray = (value: unknown): readonly unknown[] => {
    if (!Array.isArray(value)) {
        return [];
    }
    const items: readonly unknown[] = value;
    return items;
};

const readErrorPayload = (value: unknown): ApiErrorPayload => {
    const payload: ApiErrorPayload = {};
    const record = asRecord(value);
    if (!record) {
        return payload;
    }
    const error = asRecord(record.error) ?? asRecord(asArray(record.errors)[0]);
    if (!error) {
        return payload;
    }
    const code = stringValue(error.code);
    const info = stringValue(error.info);
    if (code) {
        payload.code = code;
    }
    if (info) {
        payload.info = info;
    }
    return payload;
};

/** 把 mw.Api 的多参 reject 转成 Error；只有业务错误带 error.code，供批处理区分网络错误。 */
const toApiError = (args: readonly unknown[]): Error => {
    const codeArg = args[0];
    const resultArg = args[1];
    const payload = readErrorPayload(resultArg);
    const code = payload.code ?? (typeof codeArg === "string" ? codeArg : "unknown");
    const transport = asRecord(resultArg);
    const textStatus = transport ? stringValue(transport.textStatus) : "";
    const exception = transport ? stringValue(transport.exception) : "";
    const resultText = typeof resultArg === "string" ? resultArg : "";
    const message = payload.info ?? (exception || textStatus || resultText || code);
    const error = new Error(message) as CatALotApiError;
    if (payload.code !== undefined || payload.info !== undefined) {
        error.error = payload;
    }
    return error;
};

const createBusinessError = (code: string, info: string): Error => {
    const error = new Error(info || code) as CatALotApiError;
    error.error = { code, info };
    return error;
};

const categoryNames = (items: readonly { title?: string | undefined }[] | undefined): string[] => (items ?? [])
    .map((item) => typeof item.title === "string" ? normalizeCatName(item.title) : "")
    .filter((name) => name !== "");

const createApi = (userName: string): ApiClient => {
    let client: mw.Api | null = null;
    let active: TrackedRequest | null = null;
    // 启动时的登录账号：所有写请求都带上 assertuser，账号被切换或会话失效时由服务端以
    // assertuserfailed 拒绝，批处理据此停批，避免以新身份继续写入
    const assertUser = userName.trim();
    const assertUserParam = assertUser === "" ? {} : { assertuser: assertUser };
    // 未登录时不加 assertuser（MediaWiki 没有「断言匿名」的等价参数），改为直接拒绝写入：
    // 否则批处理中途登录会把后续编辑记到新账号名下，违背「写请求绑定启动账号」的语义
    const requireLoggedIn = (): void => {
        if (assertUser === "") {
            throw createBusinessError("notloggedin", uls("未登录，已停止写入", "未登入，已停止寫入"));
        }
    };

    const getApi = (): mw.Api => {
        client ??= new mw.Api();
        return client;
    };

    const clearActive = (request: TrackedRequest): void => {
        if (active === request) {
            active = null;
        }
    };

    const request = <T>(promise: mw.Api.AbortablePromise, trackAbort = true): Promise<T> => {
        const tracked = promise as unknown as TrackedRequest;
        if (trackAbort) {
            active = tracked;
        }
        return new Promise<T>((resolve, reject) => {
            // eslint-disable-next-line promise/prefer-await-to-then, promise/prefer-catch, promise/catch-or-return -- mw.Api 以 (code, result, ...) 多参 reject，await 只能拿到 code，会丢掉 error.info
            tracked.then(
                (value) => {
                    if (trackAbort) {
                        clearActive(tracked);
                    }
                    resolve(value as T);
                    return;
                },
                (...args) => {
                    if (trackAbort) {
                        clearActive(tracked);
                    }
                    reject(toApiError(args));
                    return;
                },
            );
        });
    };

    const fetchCategoryTree = async (
        catName: string,
        subcatLimit: number,
        allowCategoryMembers: boolean,
    ): Promise<CategoryTree> => {
        const clean = normalizeCatName(catName);
        const fullTitle = `Category:${clean}`;
        const parentRequest = request<ParentCategoriesResponse>(getApi().post({
            action: "query",
            prop: "categories",
            titles: fullTitle,
            cllimit: "max",
            clshow: "!hidden",
            formatversion: 2,
        }, { timeout: API_TIMEOUT_MS }), false);
        const subRequest = allowCategoryMembers
            ? request<SubcategoriesResponse>(getApi().post({
                action: "query",
                list: "categorymembers",
                cmtitle: fullTitle,
                cmtype: "subcat",
                cmlimit: clampSubcatLimit(subcatLimit),
                formatversion: 2,
            }, { timeout: API_TIMEOUT_MS }), false)
            : Promise.resolve(null);

        const [parentResponse, subResponse] = await Promise.all([parentRequest, subRequest]);
        const page = parentResponse.query?.pages?.[0];
        return {
            missing: !page || Boolean(page.missing),
            parents: categoryNames(page?.categories),
            subs: categoryNames(subResponse?.query?.categorymembers),
        };
    };

    const fetchCategorySuggestions = async (query: string): Promise<string[]> => {
        const clean = normalizeCatName(query);
        if (!clean) {
            return [];
        }
        const response = await request<unknown>(getApi().post({
            action: "opensearch",
            namespace: 14,
            search: clean,
            limit: 12,
            format: "json",
        }, { timeout: API_TIMEOUT_MS }), false);
        return asArray(asArray(response)[1])
            .filter((item): item is string => typeof item === "string")
            .map((title) => normalizeCatName(title))
            .filter((title) => title !== "");
    };

    const fetchPageWikitext = async (title: string): Promise<PageWikitext> => {
        const response = await request<RevisionsResponse>(getApi().post({
            action: "query",
            prop: "revisions",
            titles: title,
            rvprop: "content|ids",
            rvslots: "main",
            curtimestamp: 1,
            formatversion: 2,
        }, { timeout: API_TIMEOUT_MS }));
        const page = response.query?.pages?.[0];
        const revision = page?.revisions?.[0];
        return {
            content: revision?.slots?.main?.content,
            revid: revision?.revid,
            curtimestamp: response.curtimestamp,
            missing: !page || Boolean(page.missing),
            invalid: Boolean(page?.invalid),
        };
    };

    /**
     * 参考 HotCat，通过 redirects=1&converttitles=1 将分类名规范化并解析到站点实际存在的变体页/重定向目标页
     * （converttitles 转换目标为数据库中存在的变体拼写，而非用户界面语言偏好）；非特权用户应传 batchSize=1。
     */
    const resolveCategoryVariants = async (
        catNames: readonly string[],
        batchSize = MAX_QUERY_TITLES,
    ): Promise<Map<string, string>> => {
        const result = new Map<string, string>();
        const unique: string[] = [];
        for (const raw of catNames) {
            const clean = normalizeCatName(raw);
            if (clean && !clean.includes("|") && !result.has(clean)) {
                result.set(clean, clean);
                unique.push(clean);
            }
        }
        const chunkSize = Math.min(Math.max(Math.trunc(batchSize) || 1, 1), MAX_QUERY_TITLES);
        for (let offset = 0; offset < unique.length; offset += chunkSize) {
            const chunk = unique.slice(offset, offset + chunkSize);
            const response = await request<ConvertTitlesResponse>(getApi().post({
                action: "query",
                titles: chunk.map((name) => `Category:${name}`).join("|"),
                redirects: 1,
                converttitles: 1,
                formatversion: 2,
            }, { timeout: API_TIMEOUT_MS }));
            const mappings = new Map<string, string>();
            // 仅作环路回退与等价比较（不写回页面）：converted.to 与 redirects.from 均为服务端确认存在的页面标题
            const existingTitles = new Set<string>();
            const normalized = response.query?.normalized ?? [];
            const converted = response.query?.converted ?? [];
            const redirects = response.query?.redirects ?? [];
            for (const entry of converted) {
                const rawTo = typeof entry.to === "string" ? entry.to.trim() : "";
                if (rawTo && isCategoryPrefixedTitle(rawTo)) {
                    const to = normalizeCatName(rawTo);
                    if (to) {
                        existingTitles.add(to);
                    }
                }
            }
            for (const entry of redirects) {
                const rawFrom = typeof entry.from === "string" ? entry.from.trim() : "";
                if (rawFrom && isCategoryPrefixedTitle(rawFrom)) {
                    const from = normalizeCatName(rawFrom);
                    if (from) {
                        existingTitles.add(from);
                    }
                }
            }
            for (const entry of [...normalized, ...converted, ...redirects]) {
                const rawTo = typeof entry.to === "string" ? entry.to.trim() : "";
                if (!rawTo || !isCategoryPrefixedTitle(rawTo)) {
                    continue;
                }
                const from = typeof entry.from === "string" ? normalizeCatName(entry.from) : "";
                const to = normalizeCatName(rawTo);
                if (from && to && from !== to) {
                    mappings.set(from, to);
                }
            }
            for (const name of chunk) {
                let current = name;
                const trail: string[] = [current];
                const visited = new Set<string>(trail);
                for (;;) {
                    const next = mappings.get(current);
                    if (!next) {
                        break;
                    }
                    if (visited.has(next)) {
                        // T333050 类环：无论从哪个入口进入，统一回退到环中确知存在的标题（或码点序最小项，仅用于比较）
                        const cycleStart = trail.indexOf(next);
                        const cycleNodes = trail.slice(cycleStart);
                        const existingInCycle = cycleNodes.filter((node) => existingTitles.has(node));
                        const candidates = existingInCycle.length > 0 ? existingInCycle : cycleNodes;
                        candidates.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
                        current = candidates[0];
                        break;
                    }
                    visited.add(next);
                    trail.push(next);
                    current = next;
                }
                result.set(name, current);
            }
        }
        return result;
    };

    const editPage = async (params: EditPageParams): Promise<void> => {
        requireLoggedIn();
        if (!Number.isSafeInteger(params.baserevid) || params.baserevid <= 0) {
            throw createBusinessError("invalid-baserevid", uls("无法读取页面版本", "無法讀取頁面版本"));
        }
        const payload: Record<string, string | number | boolean> = {
            action: "edit",
            title: params.title,
            text: params.text,
            baserevid: params.baserevid,
            summary: params.summary,
            watchlist: params.watchlist,
            nocreate: true,
            tags: params.tags,
            formatversion: 2,
        };
        if (assertUser !== "") {
            payload.assertuser = assertUser;
        }
        if (params.minor) {
            payload.minor = true;
        }
        if (params.bot) {
            payload.bot = true;
        }
        if (typeof params.starttimestamp === "string" && params.starttimestamp !== "") {
            payload.starttimestamp = params.starttimestamp;
        }
        const response = await request<EditResponse>(getApi().postWithToken("csrf", payload, {
            timeout: API_TIMEOUT_MS,
        }));
        const edit = response.edit;
        if (edit?.result !== "Success") {
            throw createBusinessError(edit?.code ?? "edit-failed", edit?.info ?? "");
        }
    };

    const grantFlood = async (tags: string, user: string): Promise<void> => {
        requireLoggedIn();
        await request<unknown>(getApi().postWithToken("userrights", {
            action: "userrights",
            ...assertUserParam,
            user: user || userName,
            add: "flood",
            expiry: "2 hours",
            // 理由写入权限日志，固定使用简体，不随界面语言变体转换。
            reason: "[[Help:Cat-a-lot|Cat-a-lot]]：临时启用机器用户",
            tags,
            formatversion: 2,
        }, { timeout: API_TIMEOUT_MS }));
    };

    const revokeFlood = async (tags: string, user: string): Promise<void> => {
        requireLoggedIn();
        await request<unknown>(getApi().postWithToken("userrights", {
            action: "userrights",
            ...assertUserParam,
            user: user || userName,
            remove: "flood",
            reason: "[[Help:Cat-a-lot|Cat-a-lot]]：批量分类完成，移除临时机器用户",
            tags,
            formatversion: 2,
        }, { timeout: API_TIMEOUT_MS }));
    };

    const abortActive = (): void => {
        const current = active;
        active = null;
        if (current) {
            current.abort();
        }
    };

    return {
        fetchCategoryTree,
        fetchCategorySuggestions,
        fetchPageWikitext,
        resolveCategoryVariants,
        editPage,
        grantFlood,
        revokeFlood,
        abortActive,
    };
};

const clampSubcatLimit = (value: number): number => {
    if (!Number.isFinite(value)) {
        return 50;
    }
    return Math.min(Math.max(Math.trunc(value), 1), 500);
};

export type {
    CatALotApiError,
};
export { createApi };
