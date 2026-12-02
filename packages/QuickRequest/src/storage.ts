import { DUPLICATE_SUBMIT_WINDOW_MS, SUBMISSION_RECORD_LIMIT } from "./constants.ts";
import type { SubmissionRecord } from "./types.ts";

/**
 * 持久偏好与提交记录（经 ext.gadget.LocalObjectStorage 落在浏览器 localStorage）。
 * 写入一律走 QuickRequest 自己的键；偏好读取在新键从未写过时回退旧 requestDeletion 的键——
 * 迁移语义：不回写旧键，也不把旧值复制进新键（旧键数据保持原样）。
 * 实例惰性创建，模块求值不触碰 localStorage（与 api.ts 不在求值时构造 Api 实例同理）。
 */
let storage: LocalObjectStorage | null = null;

const getStorage = (): LocalObjectStorage => {
    storage ??= new LocalObjectStorage("AnnTools-QuickRequest");
    return storage;
};

/**
 * 读取持久偏好。
 * @param key 新存储键
 * @param legacy 旧存储回退（requestDeletion 迁移：新键未写过时读旧键）
 * @returns 偏好值（字符串形态）；两处都没有时为 null
 */
const getPreference = (key: string, legacy?: { name: string; key: string }): string | null => {
    const value = getStorage().getItem<unknown>(key);
    if (typeof value === "string") {
        return value;
    }
    if (legacy !== undefined) {
        const legacyValue = new LocalObjectStorage(legacy.name).getItem<unknown>(legacy.key);
        if (legacyValue !== null && legacyValue !== undefined) {
            // 旧键存的是任意 JSON 值（requestDeletion 的 enterToSubmit 是布尔），统一转字符串形态
            return typeof legacyValue === "string" ? legacyValue : JSON.stringify(legacyValue);
        }
    }
    return null;
};

/**
 * 写入持久偏好（QuickRequest 键）。
 * @param key 存储键
 * @param value 偏好值
 */
const setPreference = (key: string, value: string): void => {
    getStorage().setItem(key, value);
};

/** 提交记录（重复提交检测用）在 QuickRequest 键下的存储键。 */
const SUBMISSION_RECORDS_KEY = "submissionRecords";

/**
 * 存储里的提交记录形态校验：值可能来自损坏数据，不合法整条丢弃。
 * @param value 待校验的值
 * @returns 是否为合法记录
 */
const isSubmissionRecord = (value: unknown): value is SubmissionRecord => {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const record = value as Record<string, unknown>;
    return typeof record.page === "string"
        && (record.sectionTitle === undefined || typeof record.sectionTitle === "string")
        && typeof record.wikitext === "string"
        && typeof record.time === "number";
};

/**
 * 读取提交记录（重复提交检测用）。读时即清理：丢弃超出窗口的项、按上限截断保留最新。
 * 清理结果不回写存储（读取无副作用，与偏好的迁移语义一致），下次写入时自然落盘为清理后的列表。
 * @returns 窗口内的提交记录（至多 SUBMISSION_RECORD_LIMIT 条）
 */
const getSubmissionRecords = (): SubmissionRecord[] => {
    const value = getStorage().getItem<unknown>(SUBMISSION_RECORDS_KEY);
    if (!Array.isArray(value)) {
        return [];
    }
    const now = Date.now();
    return value
        .filter(isSubmissionRecord)
        .filter((record) => now - record.time < DUPLICATE_SUBMIT_WINDOW_MS)
        .slice(-SUBMISSION_RECORD_LIMIT);
};

/**
 * 追加一条提交记录（发送成功后调用）：以读时清理后的列表为基础追加，按上限截断保留最新后落盘。
 * @param record 新记录
 */
const addSubmissionRecord = (record: SubmissionRecord): void => {
    getStorage().setItem(SUBMISSION_RECORDS_KEY, [...getSubmissionRecords(), record].slice(-SUBMISSION_RECORD_LIMIT));
};

export { addSubmissionRecord, getPreference, getSubmissionRecords, setPreference };
