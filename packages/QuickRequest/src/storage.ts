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
        && typeof record.time === "number"
        && (record.targetBase === undefined || typeof record.targetBase === "string")
        && (record.ambiguous === undefined || typeof record.ambiguous === "boolean");
};

/**
 * 按窗口与上限清理记录列表：丢弃超出窗口的项、按上限截断保留最新。
 * 未来时间戳（设备时钟回拨）同样丢弃——now − time 为负会让它一直落在「窗口内」。
 * @param value 存储里的原始值（可能是损坏数据）
 * @param now 当前时刻
 * @returns 清理后的记录列表
 */
const pruneRecords = (value: unknown, now: number): SubmissionRecord[] => {
    if (!Array.isArray(value)) {
        return [];
    }
    return value
        .filter(isSubmissionRecord)
        .filter((record) => record.time <= now && now - record.time < DUPLICATE_SUBMIT_WINDOW_MS)
        .slice(-SUBMISSION_RECORD_LIMIT);
};

/**
 * 读取提交记录（重复提交检测用）。读时即清理，清理结果有变化则回写：
 * 记录只在窗口内有意义，过期项留在存储里等于让请求正文无谓地长期滞留。
 * 存储不可用（localStorage 被禁用等）时按无记录处理——重复检测只是软提示，
 * 不得因此中断发送，更不能把已成功的发送报成失败。
 * @returns 窗口内的提交记录（至多 SUBMISSION_RECORD_LIMIT 条）
 */
const getSubmissionRecords = (): SubmissionRecord[] => {
    try {
        const value = getStorage().getItem<unknown>(SUBMISSION_RECORDS_KEY);
        const records = pruneRecords(value, Date.now());
        if (Array.isArray(value) && records.length !== value.length) {
            getStorage().setItem(SUBMISSION_RECORDS_KEY, records);
        }
        return records;
    } catch (error) {
        console.warn("[QuickRequest] 读取提交记录失败", error);
        return [];
    }
};

/**
 * 追加一条提交记录：以清理后的列表为基础追加，按上限截断保留最新后落盘。
 * 写入失败同样不外抛（LocalObjectStorage 内部本就吞掉配额异常）：重复检测静默降级为无记录，
 * 绝不改变已经拿到的发送结果。
 * @param record 新记录
 */
const addSubmissionRecord = (record: SubmissionRecord): void => {
    try {
        const records = pruneRecords(getStorage().getItem<unknown>(SUBMISSION_RECORDS_KEY), Date.now());
        getStorage().setItem(SUBMISSION_RECORDS_KEY, [...records, record].slice(-SUBMISSION_RECORD_LIMIT));
    } catch (error) {
        console.warn("[QuickRequest] 写入提交记录失败", error);
    }
};

export { addSubmissionRecord, getPreference, getSubmissionRecords, setPreference };
