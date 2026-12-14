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

/** 会话失效或账号被切换时服务端返回的错误码：命中即须停批，不能继续以错误身份写入。 */
const IDENTITY_ERROR_CODES: ReadonlySet<string> = new Set([
    "assertuserfailed",
    "assertnameduserfailed",
    "notloggedin",
    "mustbeloggedin",
]);

/**
 * 读出「身份不符」类 API 错误码。
 * @param error 捕获到的错误，业务错误带 error.code
 * @returns 命中的错误码；不属于此类错误时为空字符串
 */
const identityErrorCode = (error: unknown): string => {
    const record = asRecord(error);
    const details = record ? asRecord(record.error) : null;
    const code = details ? stringValue(details.code) : "";
    return IDENTITY_ERROR_CODES.has(code) ? code : "";
};

export { asRecord, identityErrorCode, stringValue };
