import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkApplicationEligibility, checkApplicationMembership } from "../src/applicationEligibility.ts";

const { zh, commons } = vi.hoisted(() => ({
    zh: vi.fn(),
    commons: vi.fn(),
}));

vi.mock("../src/api.ts", () => ({
    getApiForSite: (site: "zh" | "commons") => ({ get: site === "zh" ? zh : commons }),
}));

/**
 * Build a contribution page for a single namespace.
 * @param count Number of rows
 * @param namespace Page namespace
 * @returns Simulated API response
 */
const page = (count: number, namespace: number) => ({
    query: { usercontribs: Array.from({ length: count }, () => ({ ns: namespace })) },
});

describe("权限申请的官方成员名单", () => {
    beforeEach(() => {
        zh.mockReset();
    });

    it("以正式维护姬名单作为正面证据，不公开名单或记录", async () => {
        zh.mockResolvedValue({
            query: { pages: [{ revisions: [{ slots: { main: { content: '{"patroller":["Example"]}' } } }] }] },
        });
        await expect(checkApplicationMembership({ groups: ["patroller", "honoredmaintainer"] }, "Example", [])).resolves.toBe("eligible");
        await expect(checkApplicationMembership({ groups: ["patroller", "honoredmaintainer"] }, "Unlisted", [])).resolves.toBe("unknown");
        expect(zh).toHaveBeenCalledWith(expect.objectContaining({ titles: "Module:UserGroup/data", rvslots: "main" }));
    });

    it("现有主站身份只给当前本人作荣誉维护人员的正面证据", async () => {
        const criterion = { groups: ["patroller", "honoredmaintainer"], currentUserFallback: "honoredmaintainer" };
        await expect(checkApplicationMembership(criterion, "Example", ["honoredmaintainer"])).resolves.toBe("eligible");
        expect(zh).not.toHaveBeenCalled();
    });

    it("名单齐备但不在其中才返回普通未匹配", async () => {
        zh.mockResolvedValue({
            query: { pages: [{ revisions: [{ slots: { main: { content: '{"sysop":[],"techeditor":[]}' } } }] }] },
        });
        await expect(checkApplicationMembership({ groups: ["sysop", "techeditor"] }, "Example", [])).resolves.toBe("below");
    });
});

describe("权限申请可核对的贡献数量", () => {
    beforeEach(() => {
        zh.mockReset();
        commons.mockReset();
    });

    it("技术编辑员合计 50 次模块编辑不足，51 次达到条件", async () => {
        zh.mockResolvedValue(page(30, 828));
        commons.mockResolvedValueOnce(page(20, 828)).mockResolvedValueOnce(page(21, 828));
        await expect(checkApplicationEligibility("techEditor", "Example")).resolves.toBe("below");
        await expect(checkApplicationEligibility("techEditor", "Example")).resolves.toBe("eligible");
        expect(commons).toHaveBeenCalledWith(expect.objectContaining({ ucuser: "Example", ucnamespace: "10|828", uclimit: "max" }));
    });

    it("按 API 续页核对维护姬，超过任意单站门槛后停止该站查询", async () => {
        zh.mockResolvedValueOnce({ ...page(200, 0), "continue": { "continue": "-||", uccontinue: "next" } });
        zh.mockResolvedValueOnce({ ...page(1, 10), "continue": { "continue": "-||", uccontinue: "later" } });
        commons.mockResolvedValue(page(26, 6));
        await expect(checkApplicationEligibility("patroller", "Example")).resolves.toBe("eligible");
        expect(zh).toHaveBeenCalledTimes(2);
        expect(zh).toHaveBeenLastCalledWith(expect.objectContaining({ uccontinue: "next", ucnamespace: "0|10|14" }));
        expect(commons).toHaveBeenCalledWith(expect.objectContaining({ ucnamespace: "6|14" }));
    });

    it("管理员分别核对两站的 601 次和 51 次门槛", async () => {
        zh.mockResolvedValue(page(601, 14));
        commons.mockResolvedValueOnce(page(50, 6)).mockResolvedValueOnce(page(51, 6));
        await expect(checkApplicationEligibility("sysop", "Example")).resolves.toBe("below");
        await expect(checkApplicationEligibility("sysop", "Example")).resolves.toBe("eligible");
    });

    it("接口失败并非不合格，完整可见数量单独证明未达门槛时才拦截", async () => {
        zh.mockResolvedValueOnce(page(201, 14)).mockResolvedValueOnce(page(200, 14));
        commons.mockRejectedValue(new Error("unavailable"));
        await expect(checkApplicationEligibility("patroller", "Example")).resolves.toBe("unknown");
        await expect(checkApplicationEligibility("patroller", "Example")).resolves.toBe("below");
    });
});
