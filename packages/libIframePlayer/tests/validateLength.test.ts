import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { validateLength } from "#packages/libIframePlayer/src/validateLength.ts";

describe("validateLength", () => {
    it("在空值、缺省值或非字符串输入时回退到默认值", () => {
        assert.deepEqual(validateLength(undefined, "441px"), { valid: false, value: "441px" });
        assert.deepEqual(validateLength("", "441px"), { valid: false, value: "441px" });
        assert.deepEqual(validateLength(480, "441px"), { valid: false, value: "441px" });
        assert.deepEqual(validateLength("abc", undefined), { valid: false, value: undefined });
    });

    it("拒绝零、负数与非法单位", () => {
        assert.deepEqual(validateLength("0px", "441px"), { valid: false, value: "441px" });
        assert.deepEqual(validateLength("-10px", "441px"), { valid: false, value: "441px" });
        assert.deepEqual(validateLength("100foo", "441px"), { valid: false, value: "441px" });
        assert.deepEqual(validateLength("10.px", "441px"), { valid: false, value: "441px" });
    });

    it("接受合法 CSS 长度单位（不区分大小写、含现代视口与容器单位），并为正纯数字补充 px 单位", () => {
        assert.deepEqual(validateLength("665", "441px"), { valid: true, value: "665px" });
        assert.deepEqual(validateLength("66.5", "441px"), { valid: true, value: "66.5px" });
        assert.deepEqual(validateLength("100%", "100%"), { valid: true, value: "100%" });
        assert.deepEqual(validateLength("50.5vw", "100%"), { valid: true, value: "50.5vw" });
        assert.deepEqual(validateLength("10rem", "441px"), { valid: true, value: "10rem" });
        assert.deepEqual(validateLength("2Q", "441px"), { valid: true, value: "2Q" });
        assert.deepEqual(validateLength("2q", "441px"), { valid: true, value: "2q" });
        assert.deepEqual(validateLength("10PX", "441px"), { valid: true, value: "10PX" });
        assert.deepEqual(validateLength("50dvh", "441px"), { valid: true, value: "50dvh" });
        assert.deepEqual(validateLength("80svh", "441px"), { valid: true, value: "80svh" });
        assert.deepEqual(validateLength("90lvh", "441px"), { valid: true, value: "90lvh" });
        assert.deepEqual(validateLength("20rlh", "441px"), { valid: true, value: "20rlh" });
        assert.deepEqual(validateLength("40cqw", "441px"), { valid: true, value: "40cqw" });
    });
});
