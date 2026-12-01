/** 未知值的收窄工具：API 响应里嵌套结构的读取共用。 */

/**
 * 把未知值收窄为普通对象。
 * @param value 任意值
 * @returns 对象本身；非对象或 null 时为 null
 */
const asRecord = (value: unknown): Record<string, unknown> | null => typeof value === "object"
    && value !== null
    ? value as Record<string, unknown>
    : null;

/**
 * 把未知值收窄为字符串。
 * @param value 任意值
 * @returns 字符串本身；非字符串时为空字符串
 */
const stringValue = (value: unknown): string => typeof value === "string" ? value : "";

export { asRecord, stringValue };
