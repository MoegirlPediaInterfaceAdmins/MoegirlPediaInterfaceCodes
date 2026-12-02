import type { ApiParseResponse, ApiQueryResponse } from "types-mediawiki-response";
import { SITE_ORIGINS } from "./constants.ts";
import { type ApiRejectPayload, extractInfo } from "./errors.ts";
import type { SiteId } from "./types.ts";

/** 单个请求的超时上限（ms）。jQuery $.ajax 默认无超时——慢响应会让对话框无限等待，超时后按失败路径恢复界面。 */
const REQUEST_TIMEOUT = 30000;

/** mw.Api 单例。惰性创建：QuickRequest 与 site-js 一样全站加载，模块求值时不应构造 Api 实例。 */
let apiInstance: mw.Api | null = null;

/**
 * 取 mw.Api 单例。
 * @returns API 实例
 */
const getApi = (): mw.Api => {
    apiInstance ??= new mw.Api({ ajax: { timeout: REQUEST_TIMEOUT } });
    return apiInstance;
};

/** 各目标站的 ForeignApi 单例（仅当前站与目标站不同的组合会创建）。 */
const foreignApis: Partial<Record<SiteId, mw.ForeignApi>> = {};

/**
 * 当前是否在主站（zh）上。QuickRequest 只部署 zh 与 commons（definition 的 _sites），
 * 二者以此判定互为「跨站」。
 */
const isZhHost = (): boolean => /^m?zh\.moegirl\.org\.cn$/.test(location.hostname);

/**
 * 目标站是否就是当前站。
 * @param site 目标站
 */
const isCurrentHost = (site: SiteId): boolean => site === "zh" ? isZhHost() : !isZhHost();

/**
 * 取目标站的 API：目标即当前站时为本地 mw.Api，否则为到目标站的 mw.ForeignApi（单例）。
 * 预览解析、发帖、锚点回读按类型的目标站取用（delete 在共享站发起时目标为主站）。
 * @param site 目标站
 * @returns API 实例
 */
const getApiForSite = (site: SiteId): mw.Api => {
    if (isCurrentHost(site)) {
        return getApi();
    }
    foreignApis[site] ??= new mw.ForeignApi(`${SITE_ORIGINS[site]}/api.php`, { ajax: { timeout: REQUEST_TIMEOUT } });
    return foreignApis[site];
};

/**
 * 读取页面的 wikitext。
 * @param title 页面名
 * @returns 页面内容；页面不存在时为空字符串
 */
const fetchPageContent = (title: string): Promise<string> => new Promise((resolve, reject) => {
    void getApi().post({
        action: "query",
        titles: title,
        prop: "revisions",
        rvprop: "content",
        formatversion: 2,
    })
        .then((res: unknown) => {
            const typed = res as Partial<ApiQueryResponse>;
            resolve(typed.query?.pages?.[0]?.revisions?.[0]?.content ?? "");
        })
        .catch((code: string, result?: ApiRejectPayload | null) => {
            const info = extractInfo(result);
            reject(new Error(info ? `${code}：${info}` : code));
        });
});

/**
 * 用 action=parse 渲染 wikitext 为 HTML（预览用）。
 *
 * 正文带 {{subst:}} 与模板内的 ~~~~，而真实页面是「存盘时 PST、浏览时再解析」：
 * pst=true 让服务端先做保存前变换、再解析变换后的文本，一次调用即得到与保存后一致的渲染。
 * 注意：formatversion=2 下 parse.text 是纯字符串，不是 { '*': ... }。
 *
 * title 必须传正文将要落到的页面：不传时解析上下文是 "API"，{{PAGENAME}} /
 * {{ARTICLEPAGENAME}}（编辑请求模板以它指向被请求的基页面）等会渲染出与真实保存
 * 结果不同的内容，PST 也拿不到正确的页面上下文。
 * @param wikitext 待渲染的 wikitext
 * @param title 正文所属页面，给解析器提供页面上下文
 * @param api 解析所用 API（目标站；缺省当前站）
 * @returns 渲染出的 HTML
 */
const parseWikitext = async (wikitext: string, title: string, api: mw.Api = getApi()): Promise<string> => {
    const res = await api.post({
        action: "parse",
        title,
        text: wikitext,
        contentmodel: "wikitext",
        pst: true,
        disablelimitreport: true,
        formatversion: 2,
        wrapoutputclass: "mw-parser-output",
    }) as Partial<ApiParseResponse>;
    return res.parse?.text ?? "";
};

/**
 * 是否发起渲染预览请求：自动确认用户发起 action=parse，其余用户跳过请求、
 * 直接进入纯文本预览（与渲染失败时的降级一致，见 mainDialog / previewDialog）。
 * @param userGroups 当前用户的用户组（mw.config 的 wgUserGroups）
 * @returns 是否发起渲染预览请求
 */
const canPreviewParse = (userGroups: string[]): boolean => userGroups.includes("autoconfirmed");

export { canPreviewParse, fetchPageContent, getApi, getApiForSite, isCurrentHost, isZhHost, parseWikitext };
