import type { ApiParseResponse } from "types-mediawiki-response";
import { getApi } from "./api.ts";
import { checkApplicationEligibility, checkApplicationMembership } from "./applicationEligibility.ts";
import { applicationEligibilityPolicies } from "./applicationEligibilityPolicies.ts";
import { CHANGE_TAG, DUPLICATE_SUBMIT_WINDOW_MS } from "./constants.ts";
import { describeSendError, toErrorMessage } from "./errors.ts";
import type { ApiRejectPayload } from "./errors.ts";
import {
    confirmAmbiguousRetry,
    confirmContinue,
    confirmDuplicateSubmit,
    confirmRetry,
    showError,
} from "./messageDialog.ts";
import { addSubmissionRecord, getSubmissionRecords } from "./storage.ts";
import { buildDuplicateNotice, findRecentDuplicate } from "./submissionHistory.ts";
import type { ApplicationEligibilityCheck, SendResult, Warning } from "./types.ts";

/** 发帖共用参数。 */
interface BaseSendParams {
    /** 发帖目标页面（含命名空间） */
    page: string;
    /** 最终提交正文，已含 subst 改写（由 buildSubmitText 生成） */
    wikitext: string;
    /** 是否应用编辑标签（CHANGE_TAG）；缺省应用，banAppeal 传 false 不带 tags */
    applyTag?: boolean;
    /** 发帖所用 API（目标站）；缺省当前站 */
    api?: mw.Api;
}

/** 发送参数。 */
interface SendParams extends BaseSendParams {
    watch?: boolean;
    /** 新话题的章节标题 */
    sectionTitle: string;
}

/** 追加发帖（append 模式）的参数；章节标题由模板正文自带，无 sectionTitle。 */
interface AppendParams extends BaseSendParams {
    /** 允许创建不存在的目标页（banAppeal：本人讨论页可能不存在），缺省带 nocreate */
    allowCreate?: boolean;
}

/**
 * 组装 postTopic / appendTopic 共用的编辑参数（登录校验、监视列表与条件化的编辑标签）。
 * @param applyTag 是否应用编辑标签（缺省应用）
 * @param watch 是否监视发帖页面
 * @returns 共用请求参数
 */
const commonEditParams = (applyTag?: boolean, watch = false): { assertuser: string; watchlist: string; tags?: string } => ({
    assertuser: mw.config.get("wgUserName") ?? "",
    watchlist: watch ? "watch" : "nochange",
    ...applyTag === false ? {} : { tags: CHANGE_TAG },
});

/*
 * 发送域：提交新话题（postTopic）、追加自带标题的正文（appendTopic），
 * 以及发送成功后把用户带到新话题所需的锚点回读（fetchLastSectionAnchor）与跳转（newSectionUrl / gotoNewSection），
 * 加上主框直发与预览框提交共用的发送编排（submitRequest，含重复提交软确认与提交记录写入）。
 */
/**
 * 向目标页面追加一个新话题。
 *
 * action=discussiontoolsedit + paction=addtopic（requestDeletion 已在生产环境验证）。
 * 不传 summary：始终是新话题发帖，摘要由服务端按章节标题自动生成（与所有现行入口一致）。
 * 用 .then(onOk, onError) 而非 try/catch：postWithToken 以 (code, result, ...) 多参 reject，
 * await 只会拿到第一个参数（错误码），会丢掉 result.error.info。
 *
 * 失败不抛错，返回判别联合以便上层「重试」；成功时带回 newrevid，供上层回读新章节锚点。
 * @param params 发送参数
 * @returns 发送结果
 */
const postTopic = (params: SendParams): JQuery.Promise<SendResult> =>
    (params.api ?? getApi()).postWithToken("csrf", {
        action: "discussiontoolsedit",
        paction: "addtopic",
        formatversion: 2,
        page: params.page,
        sectiontitle: params.sectionTitle,
        wikitext: params.wikitext,
        nocontent: "",
        ...commonEditParams(params.applyTag, params.watch),
    })
        .then((res: unknown) => ({
            ok: true as const,
            newrevid: (res as { discussiontoolsedit?: { newrevid?: number } } | undefined)?.discussiontoolsedit?.newrevid,
        }))
        .catch((code: string, result?: ApiRejectPayload | null) => {
            console.warn("[QuickRequest] 发送失败", code, result);
            // code "http" 是传输层失败(网络中断、超时):响应没回到客户端,服务端可能已提交。
            // addtopic 非幂等,自动重试可能重复发帖——标记 ambiguous,由上层换警示文案
            return { ok: false as const, code, detail: describeSendError(code, result), ambiguous: code === "http" };
        });

/**
 * 向目标页面追加一段自带章节标题的正文（userGroup 等申请类模板）。
 *
 * 这些模板的正文以 `== X申请 - User:{{subst:REVISIONUSER}} ==` 开头，标题在存盘替换时
 * 生成——addtopic 会再叠一层 sectiontitle 标题造成重复，故走 action=edit + section=new +
 * 空 sectiontitle（与 UserMessages 一致）：由 MediaWiki 按新章节拼接，自动在已有内容后以
 * `\n\n`（空一行）分隔、空页/新建页时不加前导空行，且不额外写入标题行，与现行入口
 * `section=new&nosummary=1`（隐藏标题框）的保存结果一致。
 * nocreate 缺省生效：目标页不存在时直接失败，避免凭空建页（版面页不可能不存在）；
 * banAppeal 例外——本人讨论页可能不存在，现行 section=new 会直接建页，allowCreate 与之对齐。
 * 不传 summary：与现行入口 `section=new&nosummary=1` 一致（sectiontitle 为空时服务端不生成新段落摘要）。
 *
 * 失败处理与 postTopic 相同（.then/.catch 而非 try/catch 的原因见其注释）；
 * append 同样非幂等，传输层失败后的重试可能重复发帖，同样标记 ambiguous。
 * @param params 发送参数
 * @returns 发送结果
 */
const appendTopic = (params: AppendParams): JQuery.Promise<SendResult> =>
    (params.api ?? getApi()).postWithToken("csrf", {
        action: "edit",
        formatversion: 2,
        title: params.page,
        section: "new",
        sectiontitle: "",
        text: params.wikitext,
        ...params.allowCreate === true ? {} : { nocreate: true },
        ...commonEditParams(params.applyTag),
    })
        .then((res: unknown) => ({
            ok: true as const,
            newrevid: (res as { edit?: { newrevid?: number } } | undefined)?.edit?.newrevid,
        }))
        .catch((code: string, result?: ApiRejectPayload | null) => {
            console.warn("[QuickRequest] 发送失败", code, result);
            return { ok: false as const, code, detail: describeSendError(code, result), ambiguous: code === "http" };
        });

/**
 * 读取指定修订里新话题的章节锚点。
 *
 * prop=sections 按文档顺序列出目录;最后一个章节未必是新话题——用户粘贴的内容或
 * 后续阶段的模板正文可能自带标题,故先按章节标题文本(line)匹配,匹配不到再退回
 * 最后一项(新话题追加在页尾,正文无标题时最后一项即它)。line 是渲染后的 HTML
 * 文本——delete 的标题「请求删除页面：[[页面]]」含内链,纯文本匹配必然失配,
 * 同样由最后一项兜底。传 oldid 而非 page,
 * 是为了把解析固定在刚保存的修订上,避免期间有人编辑导致目录位移。
 *
 * append 模式传 undefined 直接取最后一项——正文自带的标题含存盘时才替换的
 * 魔法字（{{subst:REVISIONUSER}} 等），客户端拼不出准确文本，而追加必在页尾。
 *
 * 取不到时返回空串(例如章节被合并进上一节),由调用方退化为不带锚点的跳转。
 * @param revid 刚保存的修订 ID
 * @param sectionTitle 新话题的章节标题；append 模式省略
 * @param api 回读所用 API（目标站）；缺省当前站
 * @returns 章节锚点；取不到时为空字符串
 */
const fetchLastSectionAnchor = async (revid: number | undefined, sectionTitle?: string, api: mw.Api = getApi()): Promise<string> => {
    if (!revid) {
        return "";
    }
    try {
        const res = await api.post({
            action: "parse",
            oldid: revid,
            prop: "sections",
            formatversion: 2,
        }) as Partial<ApiParseResponse>;
        const sections = res.parse?.sections ?? [];
        const matched = sectionTitle === undefined
            ? sections.at(-1)
            : sections.filter((section) => section.line === sectionTitle).at(-1) ?? sections.at(-1);
        return matched?.anchor ?? "";
    } catch (error) {
        console.warn("[QuickRequest] 读取新章节锚点失败", error);
        return "";
    }
};

/** 提交请求的发送参数；主对话框直发与预览框提交共用同一编排。 */
interface SubmitRequestParams {
    /** 发帖目标页面（含命名空间） */
    page: string;
    /** 最终提交正文，已含 subst 改写（由 buildSubmitText 生成） */
    wikitext: string;
    /**
     * 章节标题的惰性生成：在提交时调用，日期取提交时刻（预览停留跨午夜不会带前一天的日期发出）。
     * postMode 为 append 时省略——标题由模板正文在存盘替换时生成。
     */
    getSectionTitle?: () => string;
    /** 发帖方式，缺省 addtopic；语义见 RequestTypeDefinition.postMode */
    postMode?: "addtopic" | "append";
    /** append 模式下是否允许创建目标页；语义见 RequestTypeDefinition.allowCreate */
    allowCreate?: boolean;
    /** 是否应用编辑标签；语义见 RequestTypeDefinition.applyTag */
    applyTag?: boolean;
    watch?: boolean;
    /** 发帖所用 API（目标站） */
    api: mw.Api;
    /** 发帖目标站基址；目标即当前站为空串。重复检测按站隔离，缺省按当前站 */
    targetBase?: string;
    /** 提交前确认项的惰性提供者；缺省表示该类型无需确认 */
    getWarnings?: () => Promise<Warning[]>;
    eligibilityCheck?: ApplicationEligibilityCheck;
}

/** 提交过程的界面回调；主对话框与预览对话框各自实现，发送编排据此驱动界面。 */
interface SubmitHooks {
    /** 提交状态切换：置 true 时调用方应禁用提交入口防重复投递，中止/失败时置 false 恢复 */
    setSending(sending: boolean): void;
    /** 发送成功（锚点已回读）后触发；调用方在此关框并跳转 */
    onSent(anchor: string): void;
}

/**
 * 共享发送编排：确认项逐条过（任一条拒绝即止）→ 重复提交软确认（窗口内同键命中时）→
 * 发帖循环（失败可重试，传输层失败换警示文案）→ 成功即写提交记录、回读新章节锚点后交 hooks.onSent。
 * 主对话框直发与预览框提交共用。
 *
 * 整个流程不向外抛错：OOUI Process 步骤一旦 reject 会落到它内置的英文错误界面，
 * 异常一律由末尾的 catch 兜底转 showError 提示，并以 setSending(false) 恢复调用方界面。
 * @param params 发送参数
 * @param hooks 界面回调
 */
const submitRequest = async (params: SubmitRequestParams, hooks: SubmitHooks): Promise<void> => {
    hooks.setSending(true);
    try {
        if (params.eligibilityCheck) {
            const { variant, applicant, currentUserGroups } = params.eligibilityCheck;
            const policy = applicationEligibilityPolicies.get(variant);
            if (policy) {
                const { policyPage } = policy;
                const [contributions, membership] = await Promise.all([
                    checkApplicationEligibility(variant, applicant),
                    checkApplicationMembership(policy.membership, applicant, currentUserGroups),
                ]);
                if (contributions === "below" || membership === "below") {
                    hooks.setSending(false);
                    const link = $("<a>").attr({
                        href: `/${encodeURIComponent(policyPage)}`,
                        target: "_blank",
                        rel: "noopener noreferrer",
                    }).text(policyPage);
                    const message = $("<span>").text(wgULS(
                        "疑似不符合用户组申请要求，请查看",
                        "疑似不符合使用者群組申請要求，請查看",
                        undefined,
                        undefined,
                        "疑似不符合用戶組申請要求，請查閱",
                    ))
                        .append(link, "。");
                    void showError(wgULS("无法提交申请", "無法提交申請"), message);
                    return;
                }
                if (contributions === "unknown" || membership === "unknown") {
                    const choice = await confirmContinue(
                        wgULS("无法核实申请资格", "無法核實申請資格"),
                        contributions === "unknown"
                            ? wgULS("无法核实编辑次数，请确认是否提交。", "無法核實編輯次數，請確認是否提交。")
                            : wgULS(
                                "检查前置用户组失败，请确认是否提交。",
                                "檢查前置使用者群組失敗，請確認是否提交。",
                                undefined,
                                undefined,
                                "未能核查前置用戶組，請確認是否提交。",
                            ),
                    );
                    if (choice !== "continue") {
                        hooks.setSending(false);
                        return;
                    }
                }
            }
        }
        // 确认项逐条过：任何一条选择「返回修改」即中止，表单原样保留
        const warnings = params.getWarnings === undefined ? [] : await params.getWarnings();
        for (const warning of warnings) {
            if (await confirmContinue(warning.title, warning.message) !== "continue") {
                hooks.setSending(false);
                return;
            }
        }
        // append 模式正文自带章节标题；addtopic 的标题（含日期）在此刻生成，日期取提交时刻
        const append = params.postMode === "append";
        const sectionTitle = append ? "" : params.getSectionTitle?.() ?? "";
        // 重复提交检测：本浏览器窗口内提交过同键内容（目标站＋标题键；append 无标题退化为正文键）时先过软确认，
        // 不选「仍要提交」即止，表单原样保留。
        // 边界：这是单浏览器内的启发式软提示，不是并发保证——同一请求在两个标签页几乎同时提交时，
        // 两边的检查都可能读到对方尚未写入记录的旧状态；localStorage 没有原子读改写，预占记录同样
        // 消除不了竞争，只会引入「请求没发出去却被当成重复」的假阳性，故不在此实现跨标签页互斥。
        const target = {
            page: params.page,
            ...sectionTitle === "" ? {} : { sectionTitle },
            wikitext: params.wikitext,
            targetBase: params.targetBase ?? "",
        };
        const now = Date.now();
        const duplicate = findRecentDuplicate(getSubmissionRecords(), target, now, DUPLICATE_SUBMIT_WINDOW_MS);
        if (duplicate !== null) {
            const choice = await confirmDuplicateSubmit(wgULS("重复提交", "重複提交"), buildDuplicateNotice(target, duplicate, now));
            if (choice !== "resubmit") {
                hooks.setSending(false);
                return;
            }
        }
        // 任一轮出现「结果未知」都算可能已发出：即使之后重试遇到明确失败再放弃，也要留下记录
        let hadAmbiguous = false;
        for (;;) {
            const result = append
                ? await appendTopic({
                    page: params.page,
                    wikitext: params.wikitext,
                    ...params.allowCreate === undefined ? {} : { allowCreate: params.allowCreate },
                    ...params.applyTag === undefined ? {} : { applyTag: params.applyTag },
                    api: params.api,
                })
                : await postTopic({
                    watch: params.watch === true,
                    page: params.page,
                    sectionTitle,
                    wikitext: params.wikitext,
                    ...params.applyTag === undefined ? {} : { applyTag: params.applyTag },
                    api: params.api,
                });
            if (result.ok) {
                // 成功即写提交记录（先于锚点回读）：锚点查询失败不影响重复检测的记录留存
                addSubmissionRecord({ ...target, time: Date.now() });
                // 锚点必须在关框前回读：用户看到的是连续的「正在提交…」，而不是框已关闭却在干等
                const anchor = await fetchLastSectionAnchor(result.newrevid, append ? undefined : sectionTitle, params.api);
                // 成功后不恢复按钮态：调用方将在 onSent 里关框
                hooks.onSent(anchor);
                return;
            }
            // 传输层失败结果未知（请求可能已提交），换警示文案、不默认引导重试
            hadAmbiguous ||= result.ambiguous;
            const choice = result.ambiguous
                ? await confirmAmbiguousRetry(wgULS("发送结果未知", "發送結果未知"), result.detail)
                : await confirmRetry(wgULS("发送失败", "傳送失敗"), result.detail);
            if (choice !== "retry") {
                // 本次流程里出现过结果未知就此收手时记一条带标记的记录：服务器可能已经接受，
                // 不记的话下次同键提交会绕过重复确认直接再发一次
                if (hadAmbiguous) {
                    addSubmissionRecord({ ...target, time: Date.now(), ambiguous: true });
                }
                hooks.setSending(false);
                return;
            }
        }
    } catch (error) {
        // 步骤内绝不能抛：一旦 reject，OOUI 会显示它内置的英文错误界面
        hooks.setSending(false);
        void showError(wgULS("发送失败", "傳送失敗"), toErrorMessage(error));
    }
};

/**
 * 目标页面新话题的 URL。锚点为空时只给页面本身。
 * @param page 目标页面名
 * @param anchor 章节锚点
 * @param base 目标站的站点基址；目标即当前站时为空串（共享站发起的请求目标在主站，须带基址）
 * @returns URL
 */
const newSectionUrl = (page: string, anchor: string, base = ""): string => {
    const url = `${base}${mw.util.getUrl(page)}`;
    return anchor === "" ? url : `${url}#${encodeURIComponent(anchor)}`;
};

/**
 * 在当前标签页跳到目标页面的新话题。
 *
 * 已经身处目标页面时不能直接 location.assign：只有 hash 不同属同文档导航，页面不会重新加载，
 * 而新话题并不在现有 DOM 里，浏览器只会静默地不滚动。故先写入 hash 再 reload，让新文档按锚点定位。
 * （目标在别的站点时不存在同文档场景，直接 assign 绝对地址。）
 * @param page 目标页面名
 * @param anchor 章节锚点；为空时跳到页面顶部
 * @param base 目标站的站点基址；目标即当前站时为空串
 */
const gotoNewSection = (page: string, anchor: string, base = ""): void => {
    const url = newSectionUrl(page, anchor, base);
    if (base === "" && mw.config.get("wgPageName") === page.replace(/ /g, "_")) {
        location.hash = new URL(url, location.href).hash;
        location.reload();
        return;
    }
    location.assign(url);
};

export { type AppendParams, fetchLastSectionAnchor, gotoNewSection, newSectionUrl, postTopic, appendTopic, type SendParams, type SubmitHooks, type SubmitRequestParams, submitRequest };
