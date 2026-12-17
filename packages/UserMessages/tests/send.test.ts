import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { postWithToken } = vi.hoisted(() => ({ postWithToken: vi.fn() }));

vi.mock("#packages/UserMessages/src/api.ts", () => ({
    api: { postWithToken },
}));

const rejection = (code: string, result?: unknown) => ({
    then: () => ({
        "catch": (onRejected: (rejectCode: string, rejectResult?: unknown) => unknown) =>
            Promise.resolve(onRejected(code, result)),
    }),
});

const params = { targetUser: "Example", text: "body", summary: "summary" };

describe("sendEdit", () => {
    beforeEach(() => {
        vi.resetModules();
        postWithToken.mockReset();
        vi.stubGlobal("window", {});
        vi.stubGlobal("wgULS", (simplified: string) => simplified);
        vi.stubGlobal("mw", { config: { get: () => "Tester" } });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("API 明确返回成功并带回 newrevid 才视为成功", async () => {
        postWithToken.mockResolvedValueOnce({ edit: { result: "Success", newrevid: 123 } });
        const { sendEdit } = await import("#packages/UserMessages/src/send.ts");
        await expect(sendEdit(params)).resolves.toEqual({ ok: true, newrevid: 123 });
        expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
            action: "edit",
            title: "User talk:Example",
            section: "new",
            sectiontitle: "",
            text: "body",
            summary: "summary",
        }));
    });

    it("API 明确返回错误码时按明确失败处理", async () => {
        postWithToken.mockReturnValueOnce(rejection("badtoken", { error: { code: "badtoken", info: "Token mismatch" } }));
        const { sendEdit } = await import("#packages/UserMessages/src/send.ts");
        const result = await sendEdit(params);
        expect(result).toMatchObject({ ok: false, ambiguous: false, code: "badtoken" });
        if (!result.ok) {
            expect(result.detail).toContain("登录令牌已失效");
        }
    });

    it("API 返回 Action 内失败分支时按明确失败处理", async () => {
        postWithToken.mockResolvedValueOnce({ edit: { result: "Failure", code: "captcha", info: "请输入验证码" } });
        const { sendEdit } = await import("#packages/UserMessages/src/send.ts");
        const result = await sendEdit(params);
        expect(result).toMatchObject({ ok: false, ambiguous: false, code: "captcha" });
        if (!result.ok) {
            expect(result.detail).toContain("请输入验证码");
        }
    });

    it("传输层失败结果未知，标记为 ambiguous", async () => {
        postWithToken.mockReturnValueOnce(rejection("http"));
        const { sendEdit } = await import("#packages/UserMessages/src/send.ts");
        await expect(sendEdit(params)).resolves.toMatchObject({ ok: false, ambiguous: true, code: "http" });
    });

    it.each([
        ["空响应", {}],
        ["缺少 newrevid", { edit: { result: "Success" } }],
        ["未知结果", { edit: { result: "Other" } }],
    ])("响应未确认保存成功时不报成功：%s", async (_name, response) => {
        postWithToken.mockResolvedValueOnce(response);
        const { sendEdit } = await import("#packages/UserMessages/src/send.ts");
        await expect(sendEdit(params)).resolves.toMatchObject({ ok: false, ambiguous: true });
    });
});
