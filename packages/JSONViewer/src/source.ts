import type { ApiQueryResponseWithResult, QueryPage } from "types-mediawiki-response";

/** 差异页下方渲染的是新版；无法确认实际渲染的版本时不替换原内容。 */
export const renderedRevisionId = (
    revisionId: number,
    diffNewId: number | null | undefined,
): number | undefined => {
    if (!Number.isSafeInteger(revisionId) || revisionId <= 0 || (diffNewId ?? revisionId) !== revisionId) {
        return undefined;
    }
    return revisionId;
};

/** 只读取指定版本的主 slot，不回退到页面最新版本。 */
export const pageSource = async (revisionId: number): Promise<string | undefined> => {
    const api = new mw.Api();
    const res = await api.post({
        action: "query",
        prop: "revisions",
        formatversion: "2",
        revids: revisionId,
        rvprop: "ids|content",
        rvslots: "main",
    }) as Partial<ApiQueryResponseWithResult>;
    const pages = res.query?.pages as QueryPage<"revisions">[] | undefined;
    const revision = pages?.[0]?.revisions?.[0];
    return revision?.revid === revisionId ? revision.slots?.main?.content : undefined;
};
