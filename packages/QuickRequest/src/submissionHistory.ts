import type { SubmissionRecord } from "./types.ts";

/*
 * 重复提交检测的纯逻辑域：同键命中判断、耗时文案与确认正文组装。
 * 记录的持久化在 storage.ts（读写与读时清理），流程接入在 send.ts 的 submitRequest。
 */

/** 重复命中比对的键：提交内容去掉时刻（sectionTitle 有值走标题键，否则走正文键）。 */
type SubmissionKey = Omit<SubmissionRecord, "time">;

/**
 * 在提交记录里找窗口内最近的一条同键记录。
 * 键 = 目标站基址 ＋ 目标页 ＋ 章节标题（addtopic）；目标无章节标题时（append 类）退化为正文逐字比对。
 * 「10 分钟内」不含边界，未来时间戳（设备时钟回拨）同样不算窗口内。
 * @param records 候选记录（经 storage 读时清理后的列表）
 * @param target 本次提交的目标键
 * @param now 当前时刻
 * @param windowMs 窗口时长（ms）
 * @returns 命中取 time 最近的一条；无命中为 null
 */
const findRecentDuplicate = (
    records: SubmissionRecord[],
    target: SubmissionKey,
    now: number,
    windowMs: number,
): SubmissionRecord | null => {
    let matched: SubmissionRecord | null = null;
    for (const record of records) {
        if (record.page !== target.page || (record.targetBase ?? "") !== (target.targetBase ?? "")) {
            continue;
        }
        // 标题键：目标带章节标题时只比对标题；append 类无标题，比对正文逐字相等。
        // 正文键额外要求记录本身也无章节标题——addtopic 记录不能与 append 正文互相命中
        const sameKey = target.sectionTitle
            ? record.sectionTitle === target.sectionTitle
            : record.sectionTitle === undefined && record.wikitext === target.wikitext;
        if (sameKey && record.time <= now && now - record.time < windowMs && (matched === null || record.time > matched.time)) {
            matched = record;
        }
    }
    return matched;
};

/**
 * 距上次提交的耗时文案。
 * 不足 60 秒（含时钟回拨导致的负值）为「刚刚」，否则「N 分钟前」（分钟向下取整）。
 * @param from 上次提交时刻
 * @param now 当前时刻
 * @returns 耗时文案
 */
const formatElapsed = (from: number, now: number): string => {
    const elapsed = now - from;
    if (elapsed < 60000) {
        return wgULS("刚刚", "剛剛");
    }
    const minutes = Math.floor(elapsed / 60000);
    return wgULS(`${minutes} 分钟前`, `${minutes} 分鐘前`);
};

/**
 * 重复提交确认的正文。只陈述「刚提交过相同标题/内容」这一事实，不涉任何其他缘由。
 * @param target 本次提交的目标键（决定「相同标题 / 相同内容」的措辞）
 * @param record 命中的最近记录（耗时文案取其 time）
 * @param now 当前时刻
 * @returns 确认正文
 */
const buildDuplicateNotice = (target: SubmissionKey, record: SubmissionRecord, now: number): string => {
    const elapsed = formatElapsed(record.time, now);
    const kind = target.sectionTitle ? wgULS("标题", "標題") : wgULS("内容", "內容");
    // 结果未知的记录：不能用「提交过」断言，服务器可能并未接受，措辞须保留不确定性
    if (record.ambiguous === true) {
        return wgULS(
            `您${elapsed}提交过相同${kind}的请求，但当时结果未知（可能已经发出），确定要再次提交吗？`,
            `您${elapsed}提交過相同${kind}的請求，但當時結果未知（可能已經發出），確定要再次提交嗎？`,
        );
    }
    return wgULS(
        `您${elapsed}提交过相同${kind}的请求，确定要再次提交吗？`,
        `您${elapsed}提交過相同${kind}的請求，確定要再次提交嗎？`,
    );
};

export { buildDuplicateNotice, findRecentDuplicate, formatElapsed };
