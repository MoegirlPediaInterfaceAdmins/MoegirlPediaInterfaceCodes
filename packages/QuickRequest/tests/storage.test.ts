import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DUPLICATE_SUBMIT_WINDOW_MS, SUBMISSION_RECORD_LIMIT } from "../src/constants.ts";
import { addSubmissionRecord, getSubmissionRecords } from "../src/storage.ts";
import type { SubmissionRecord } from "../src/types.ts";

/*
 * LocalObjectStorage 极简桩类：带前缀的内存后备，跨实例共享同一份（贴近真实实现的 localStorage 语义）。
 * 类与后备 Map 都定义在文件作用域：storage.ts 模块级缓存的实例会在首个用例里创建一次、
 * 之后一直复用，若每轮 beforeEach 新建类，缓存实例闭包的将是首轮的后备、清不干净；
 * 固定一份后，beforeEach 清空后备即重置存储状态。
 */
const backing = new Map<string, unknown>();

class LocalObjectStorageStub {
    readonly #keyPrefix: string;

    constructor(prefix?: string) {
        this.#keyPrefix = prefix ?? "";
    }

    getItem(key: string): unknown {
        const value = backing.get(`${this.#keyPrefix}:${key}`);
        return value === undefined ? null : value;
    }

    setItem(key: string, value: unknown): void {
        backing.set(`${this.#keyPrefix}:${key}`, value);
    }
}

describe("storage.ts 的提交记录读写", () => {
    beforeEach(() => {
        backing.clear();
        vi.stubGlobal("LocalObjectStorage", LocalObjectStorageStub);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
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
});
