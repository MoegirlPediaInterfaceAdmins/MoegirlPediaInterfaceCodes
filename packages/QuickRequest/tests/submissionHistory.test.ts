import { describe, expect, it } from "vitest";
import { DUPLICATE_SUBMIT_WINDOW_MS } from "#packages/QuickRequest/src/constants.ts";
import { buildDuplicateNotice, findRecentDuplicate, formatElapsed } from "#packages/QuickRequest/src/submissionHistory.ts";
import type { SubmissionRecord } from "#packages/QuickRequest/src/types.ts";

describe("submissionHistory.ts 的同键命中判断", () => {
    it("窗口边界：600000−1 命中、600001 不命中", () => {
        const now = 10_000_000_000;
        const target = { page: "Example_talk", sectionTitle: "编辑请求 - Someone - 2026.12.02", wikitext: "毫不相干的正文" };

        const inWindow: SubmissionRecord[] = [{
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.12.02",
            wikitext: "上次的正文",
            time: now - (DUPLICATE_SUBMIT_WINDOW_MS - 1),
        }];
        expect(findRecentDuplicate(inWindow, target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBe(inWindow[0]);

        const outOfWindow: SubmissionRecord[] = [{
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.12.02",
            wikitext: "上次的正文",
            time: now - (DUPLICATE_SUBMIT_WINDOW_MS + 1),
        }];
        expect(findRecentDuplicate(outOfWindow, target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBeNull();
    });

    it("标题键：目标带章节标题时按页名＋标题比对，正文不参与", () => {
        const now = 10_000_000_000;
        const records: SubmissionRecord[] = [
            { page: "Example_talk", sectionTitle: "标题甲", wikitext: "正文一", time: now - 1000 },
            { page: "Example_talk", sectionTitle: "标题乙", wikitext: "正文二", time: now - 1000 },
            { page: "Other_talk", sectionTitle: "标题甲", wikitext: "正文三", time: now - 1000 },
        ];
        const target = { page: "Example_talk", sectionTitle: "标题甲", wikitext: "毫不相干的正文" };

        expect(findRecentDuplicate(records, target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBe(records[0]);
        // 同页不同标题不算命中
        expect(findRecentDuplicate(records, { ...target, sectionTitle: "标题丙" }, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBeNull();
        // 同页同标题但正文不同照样命中（标题键不比对正文）
        expect(findRecentDuplicate(records, { page: "Example_talk", sectionTitle: "标题乙", wikitext: "毫不相干的正文" }, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBe(records[1]);
        // 记录缺章节标题时不与带标题的目标命中（undefined ≠ 标题串）
        expect(
            findRecentDuplicate([{ page: "Example_talk", wikitext: "正文一", time: now - 1000 }], target, now, DUPLICATE_SUBMIT_WINDOW_MS),
        ).toBeNull();
    });

    it("跨站同名页不算命中：目标站必须一致", () => {
        const now = 10_000_000_000;
        const target = {
            page: "萌娘百科_talk:讨论版/权限变更",
            sectionTitle: "编辑请求 - Someone - 2026.12.02",
            wikitext: "正文",
            targetBase: "https://zh.moegirl.org.cn",
        };
        // 缺省 targetBase 的记录按当前站处理，与主站目标不命中
        const currentSite: SubmissionRecord = { page: target.page, sectionTitle: target.sectionTitle, wikitext: target.wikitext, time: now - 1000 };
        const mainSite: SubmissionRecord = { ...currentSite, targetBase: "https://zh.moegirl.org.cn" };

        expect(findRecentDuplicate([currentSite], target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBeNull();
        expect(findRecentDuplicate([mainSite], target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBe(mainSite);
    });

    it("append 正文键不与 addtopic 记录互相命中", () => {
        const now = 10_000_000_000;
        const body = "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\n正文";
        // 同页同正文，但这条记录是带章节标题的 addtopic 提交
        const addtopic: SubmissionRecord = { page: "萌娘百科_talk:讨论版/权限变更", sectionTitle: "维护姬申请", wikitext: body, time: now - 1000 };

        expect(
            findRecentDuplicate([addtopic], { page: "萌娘百科_talk:讨论版/权限变更", wikitext: body }, now, DUPLICATE_SUBMIT_WINDOW_MS),
        ).toBeNull();
    });

    it("未来时间戳（时钟回拨）不算窗口内", () => {
        const now = 10_000_000_000;
        const record: SubmissionRecord = { page: "Example_talk", sectionTitle: "标题", wikitext: "正文", time: now + 1000 };

        expect(
            findRecentDuplicate([record], { page: "Example_talk", sectionTitle: "标题", wikitext: "正文" }, now, DUPLICATE_SUBMIT_WINDOW_MS),
        ).toBeNull();
    });

    it("append 正文键：目标无章节标题时按页名＋正文逐字比对", () => {
        const now = 10_000_000_000;
        const records: SubmissionRecord[] = [
            { page: "萌娘百科_talk:讨论版/权限变更", wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\n正文", time: now - 1000 },
        ];

        expect(
            findRecentDuplicate(records, { page: "萌娘百科_talk:讨论版/权限变更", wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\n正文" }, now, DUPLICATE_SUBMIT_WINDOW_MS),
        ).toBe(records[0]);
        // 正文有一字之差即不命中
        expect(
            findRecentDuplicate(records, { page: "萌娘百科_talk:讨论版/权限变更", wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\n正文（改）" }, now, DUPLICATE_SUBMIT_WINDOW_MS),
        ).toBeNull();
        // 同正文不同页不算命中
        expect(
            findRecentDuplicate(records, { page: "Other_talk", wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\n正文" }, now, DUPLICATE_SUBMIT_WINDOW_MS),
        ).toBeNull();
    });

    it("多条命中取 time 最近的一条（与列表顺序无关）", () => {
        const now = 10_000_000_000;
        const older: SubmissionRecord = { page: "Example_talk", sectionTitle: "标题", wikitext: "正文A", time: now - 5000 };
        const newer: SubmissionRecord = { page: "Example_talk", sectionTitle: "标题", wikitext: "正文B", time: now - 1000 };
        const target = { page: "Example_talk", sectionTitle: "标题", wikitext: "正文C" };

        expect(findRecentDuplicate([older, newer], target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBe(newer);
        expect(findRecentDuplicate([newer, older], target, now, DUPLICATE_SUBMIT_WINDOW_MS)).toBe(newer);
    });
});

describe("submissionHistory.ts 的耗时文案", () => {
    it("不足 60 秒为「刚刚」，60 秒起为「N 分钟前」（分钟向下取整）", () => {
        const now = 10_000_000_000;

        expect(formatElapsed(now, now)).toBe("刚刚");
        expect(formatElapsed(now - 59000, now)).toBe("刚刚");
        // 恰好 60 秒已不在「不足 60 秒」内
        expect(formatElapsed(now - 60000, now)).toBe("1 分钟前");
        expect(formatElapsed(now - 61000, now)).toBe("1 分钟前");
        // 90 秒向下取整为 1 分钟：区分 floor 与 round 的实现
        expect(formatElapsed(now - 90000, now)).toBe("1 分钟前");
        expect(formatElapsed(now - 125000, now)).toBe("2 分钟前");
    });

    it("时钟回拨（耗时为负）回落「刚刚」", () => {
        const now = 10_000_000_000;

        expect(formatElapsed(now + 30000, now)).toBe("刚刚");
    });
});

describe("submissionHistory.ts 的重复确认正文", () => {
    it("标题键形态：相同标题", () => {
        const now = 10_000_000_000;
        const target = { page: "Example_talk", sectionTitle: "编辑请求 - Someone - 2026.12.02", wikitext: "正文" };
        const record: SubmissionRecord = { ...target, time: now - 1000 };

        expect(buildDuplicateNotice(target, record, now)).toBe("您刚刚提交过相同标题的请求，确定要再次提交吗？");
    });

    it("结果未知（ambiguous）的记录换用保留不确定性的措辞", () => {
        const now = 10_000_000_000;
        const target = { page: "Example_talk", sectionTitle: "编辑请求 - Someone - 2026.12.02", wikitext: "正文" };
        const record: SubmissionRecord = { ...target, time: now - 1000, ambiguous: true };

        expect(buildDuplicateNotice(target, record, now)).toBe("您刚刚提交过相同标题的请求，但当时结果未知（可能已经发出），确定要再次提交吗？");
    });

    it("append 正文键形态：相同内容，耗时取命中的那条记录", () => {
        const now = 10_000_000_000;
        const target = { page: "萌娘百科_talk:讨论版/权限变更", wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\n正文" };
        const record: SubmissionRecord = { ...target, time: now - 61000 };

        expect(buildDuplicateNotice(target, record, now)).toBe("您1 分钟前提交过相同内容的请求，确定要再次提交吗？");
    });
});
