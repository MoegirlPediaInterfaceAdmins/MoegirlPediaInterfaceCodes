import type { IframePlayerLengthResult } from "./types.ts";

// 匹配带合法 CSS 长度单位的正数（不含前导正负号）。
const CSS_LENGTH_PATTERN = /^(?:\d+|\d*\.\d+)(?:em|ex|ch|rem|vw|vh|vmin|vmax|cm|mm|Q|in|pc|pt|px|%)$/;
// 匹配省略单位的正整数或正小数。
const PURE_NUMBER_PATTERN = /^(?:\d+|\d*\.\d+)$/;

export const validateLength = (length: unknown, defaultValue?: string): IframePlayerLengthResult => {
    if (typeof length !== "string" || length.length === 0) {
        return { valid: false, value: defaultValue };
    }
    const parsedNumber = Number.parseFloat(length.replace(/[a-z]+/i, ""));
    if (Number.isNaN(parsedNumber) || parsedNumber <= 0) {
        return { valid: false, value: defaultValue };
    }
    if (CSS_LENGTH_PATTERN.test(length)) {
        return { valid: true, value: length };
    }
    if (PURE_NUMBER_PATTERN.test(length)) {
        return { valid: true, value: `${length}px` };
    }
    return { valid: false, value: defaultValue };
};
