import { describe, expect, it } from "vitest";
import { canPreviewParse } from "#packages/QuickRequest/src/api.ts";

describe("canPreviewParse", () => {
    it("自动确认用户发起渲染预览请求", () => {
        expect(canPreviewParse(["*", "user", "autoconfirmed"])).toBe(true);
    });

    it("未自动确认的用户不发起渲染预览请求", () => {
        expect(canPreviewParse(["*", "user"])).toBe(false);
    });

    it("没有用户组信息时不发起渲染预览请求", () => {
        expect(canPreviewParse([])).toBe(false);
    });
});
