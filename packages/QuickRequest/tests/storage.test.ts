import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DUPLICATE_SUBMIT_WINDOW_MS, SUBMISSION_RECORD_LIMIT } from "#packages/QuickRequest/src/constants.ts";
import { addSubmissionRecord, getSubmissionRecords } from "#packages/QuickRequest/src/storage.ts";
import type { SubmissionRecord } from "#packages/QuickRequest/src/types.ts";

/*
 * LocalObjectStorage 极简桩类：带前缀的内存后备，跨实例共享同一份（贴近真实实现的 localStorage 语义）。
 * 类与后备 Map 都定义在文件作用域：storage.ts 模块级缓存的实例会在首个用例里创建一次、
 * 之后一直复用，若每轮 beforeEach 新建类，缓存实例闭包的将是首轮的后备、清不干净；
 * 固定一份后，beforeEach 清空后备即重置存储状态。
 */
const backing = new Map<string, unknown>();
/** 模拟 localStorage 不可用：getItem 抛 SecurityError、setItem 抛配额异常（真实实现会吞掉后者） */
let throwOnGet = false;
let throwOnSet = false;

class LocalObjectStorageStub {
    readonly #keyPrefix: string;

    constructor(prefix?: string) {
        this.#keyPrefix = prefix ?? "";
    }

    getItem(key: string): unknown {
        if (throwOnGet) {
            throw new Error("storage denied");
        }
        const value = backing.get(`${this.#keyPrefix}:${key}`);
        return value === undefined ? null : value;
    }

    setItem(key: string, value: unknown): void {
        if (throwOnSet) {
            throw new Error("quota exceeded");
        }
        backing.set(`${this.#keyPrefix}:${key}`, value);
    }
}

describe("storage.ts 的提交记录读写", () => {
    beforeEach(() => {
        backing.clear();
        throwOnGet = false;
        throwOnSet = false;
        vi.stubGlobal("LocalObjectStorage", LocalObjectStorageStub);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("未写过时读取返回空数组", () => {
        expect(getSubmissionRecords()).toEqual([]);
    });

    it("写入的记录可读回", () => {
        const record: SubmissionRecord = { page: "Example_talk", sectionTitle: "编辑请求 - Someone - 2026.12.02", wikitext: "正文", time: Date.now() };
        addSubmissionRecord(record);

        expect(getSubmissionRecords()).toEqual([record]);
    });

    it("超出窗口的记录读取时被清，不进入返回列表", () => {
        // add 无条件落盘新记录（生产里 time 恒为当下），超窗与否由读取侧判断
        const stale: SubmissionRecord = { page: "Example_talk", sectionTitle: "旧标题", wikitext: "旧正文", time: Date.now() - DUPLICATE_SUBMIT_WINDOW_MS - 1 };
        addSubmissionRecord(stale);
        expect(getSubmissionRecords()).toEqual([]);

        const fresh: SubmissionRecord = { page: "Example_talk", sectionTitle: "新标题", wikitext: "新正文", time: Date.now() };
        addSubmissionRecord(fresh);
        expect(getSubmissionRecords()).toEqual([fresh]);
    });

    it("超出上限截断，保留最新", () => {
        const total = SUBMISSION_RECORD_LIMIT + 5;
        for (let i = 0; i < total; i++) {
            addSubmissionRecord({ page: `Example_talk/${i}`, wikitext: `正文${i}`, time: Date.now() - total + i });
        }

        const records = getSubmissionRecords();
        expect(records).toHaveLength(SUBMISSION_RECORD_LIMIT);
        // 最早的 5 条被截去：首条是第 6 次提交，最新一条（末位）仍在
        expect(records[0]?.page).toBe("Example_talk/5");
        expect(records.at(-1)?.page).toBe(`Example_talk/${total - 1}`);
    });

    it("存储不可用时读返回空表、写静默失败，均不外抛", () => {
        // localStorage 被禁用时 getItem 会抛 SecurityError，写入失败则可能是配额异常：
        // 重复检测只是软提示，两条路径都不得中断发送或把成功发送报成失败
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        addSubmissionRecord({ page: "Example_talk", wikitext: "正文", time: Date.now() });

        throwOnGet = true;
        expect(() => getSubmissionRecords()).not.toThrow();
        expect(getSubmissionRecords()).toEqual([]);

        throwOnGet = false;
        throwOnSet = true;
        expect(() => {
            addSubmissionRecord({ page: "Example_talk", wikitext: "新正文", time: Date.now() });
        }).not.toThrow();
    });

    it("未来时间戳（时钟回拨）读取时被清，不进入返回列表", () => {
        // 只看 now − time < 窗口会把未来时间戳当成「刚刚」，记录将永远命中
        backing.set("AnnTools-QuickRequest:submissionRecords", [
            { page: "Example_talk", wikitext: "正文", time: Date.now() + 60000 },
        ]);

        expect(getSubmissionRecords()).toEqual([]);
    });

    it("读取时的清理结果回写存储，过期正文不长期滞留", () => {
        const now = Date.now();
        const stale: SubmissionRecord = { page: "Example_talk", wikitext: "过期正文", time: now - DUPLICATE_SUBMIT_WINDOW_MS - 1 };
        const fresh: SubmissionRecord = { page: "Example_talk", wikitext: "近期正文", time: now };
        backing.set("AnnTools-QuickRequest:submissionRecords", [stale, fresh]);

        expect(getSubmissionRecords()).toEqual([fresh]);
        // 落盘的也只剩清理后的列表
        expect(backing.get("AnnTools-QuickRequest:submissionRecords")).toEqual([fresh]);
    });

    it("损坏记录整条丢弃；targetBase 与 ambiguous 类型合法时保留", () => {
        const now = Date.now();
        const valid: SubmissionRecord = {
            page: "Example_talk",
            wikitext: "正文",
            time: now - 1000,
            targetBase: "https://zh.moegirl.org.cn",
            ambiguous: true,
        };
        backing.set("AnnTools-QuickRequest:submissionRecords", [
            valid,
            { ...valid, page: 1 },
            { ...valid, targetBase: 1 },
            { ...valid, ambiguous: "yes" },
            { ...valid, time: "now" },
        ]);

        expect(getSubmissionRecords()).toEqual([valid]);
    });
});
