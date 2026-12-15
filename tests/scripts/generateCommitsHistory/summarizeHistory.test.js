import { describe, expect, it } from "vitest";
import summarizeHistory from "../../../scripts/generateCommitsHistory/summarizeHistory.js";

// 与 Gadget-queryContributions 的展示一致：每个范围覆盖「生成时刻所在日（北京时间）
// 往前推 N 天」的 0 点至今
const now = Date.parse("2026-12-02T08:00:00+08:00");
const commit = (datetime, changedFiles = 1) => ({ commit: datetime, datetime, changedFiles });
const zeros = { all: 0, "365d": 0, "180d": 0 };

describe("summarizeHistory", () => {
    it("记录生成时刻，以及按北京时间当天 0 点往前推算的两个起点", () => {
        const { generatedAt, since, users } = summarizeHistory({}, {}, now);
        expect(generatedAt).toBe("2026-12-02T08:00:00+08:00");
        expect(since).toEqual({ "365d": "2025-12-02T00:00:00+08:00", "180d": "2026-06-05T00:00:00+08:00" });
        expect(users).toEqual({});
    });

    it("只输出 U: 用户，过滤界面与 Widget 历史中没有站内映射的作者", () => {
        const records = [commit("2026-11-01T00:00:00.000Z")];
        const { users } = summarizeHistory({ "GH:A": records, "U:A": records }, { "GH:B": records, "U:": records }, now);
        expect(Object.keys(users)).toEqual(["U:A"]);
        expect(users["U:A"].interface).toEqual({ all: 1, "365d": 1, "180d": 1 });
    });

    it("跨闰年时往前推的是天数，不是去年同月同日", () => {
        const { since } = summarizeHistory({}, {}, Date.parse("2028-03-01T10:30:00+08:00"));
        expect(since["365d"]).toBe("2027-03-02T00:00:00+08:00");
    });

    it("起点不依赖运行环境的时区：datetime 以 UTC 写出的等价时刻同样计入", () => {
        const commits = { "U:A": [commit("2025-12-01T16:00:00.000Z", 3), commit("2026-06-04T16:00:00.000Z", 5)] };
        expect(summarizeHistory(commits, {}, now).users["U:A"].interface).toEqual({ all: 8, "365d": 8, "180d": 5 });
    });

    it.each([
        ["2025-12-01T15:59:59.000Z", { all: 1, "365d": 0, "180d": 0 }],
        ["2025-12-01T16:00:00.000Z", { all: 1, "365d": 1, "180d": 0 }],
        ["2026-06-04T15:59:59.000Z", { all: 1, "365d": 1, "180d": 0 }],
        ["2026-06-04T16:00:00.000Z", { all: 1, "365d": 1, "180d": 1 }],
    ])("提交时间 %s 的计数为 %j", (datetime, expected) => {
        expect(summarizeHistory({ "U:A": [commit(datetime)] }, {}, now).users["U:A"].interface).toEqual(expected);
    });

    it("各范围都是 changedFiles 之和，changedFiles 为 0 的记录不影响任何范围", () => {
        const commits = { "U:A": [commit("2026-11-01T00:00:00.000Z", 4), commit("2026-11-02T00:00:00.000Z", 0), commit("2020-01-01T00:00:00.000Z", 7)] };
        expect(summarizeHistory(commits, {}, now).users["U:A"].interface).toEqual({ all: 11, "365d": 4, "180d": 4 });
    });

    it("用户只出现在一份记录里时，另一组三个值为 0", () => {
        const { users } = summarizeHistory({}, { "U:A": [commit("2026-11-01T00:00:00.000Z", 2)] }, now);
        expect(users["U:A"]).toEqual({ "interface": zeros, widget: { all: 2, "365d": 2, "180d": 2 }, lastInterfaceAdminEdit: "2026-11-01T08:00:00+08:00" });
    });

    it("按用户名排序，同一用户在两份记录里的计数各自汇总", () => {
        const { users } = summarizeHistory({ "U:B": [commit("2026-11-01T00:00:00.000Z")], "U:A": [commit("2026-11-01T00:00:00.000Z")] }, { "U:A": [commit("2026-11-02T00:00:00.000Z", 6)] }, now);
        expect(Object.keys(users)).toEqual(["U:A", "U:B"]);
        expect(users["U:A"]).toEqual({ "interface": { all: 1, "365d": 1, "180d": 1 }, widget: { all: 6, "365d": 6, "180d": 6 }, lastInterfaceAdminEdit: "2026-11-02T08:00:00+08:00" });
        expect(users["U:B"].widget).toEqual(zeros);
    });

    it("专项活跃度排除早于 365 日起点和无改动的记录", () => {
        const previous = commit("2025-12-01T23:59:59+08:00");
        const atStart = commit("2025-12-02T00:00:00+08:00");
        const unchanged = commit("2026-11-02T00:00:00+08:00", 0);
        const { users } = summarizeHistory({ "U:A": [previous], "U:B": [atStart] }, { "U:A": [unchanged], "U:B": [unchanged] }, now, {
            "U:A": [previous],
            "U:B": [atStart],
        });
        expect(users["U:A"].lastInterfaceAdminEdit).toBeNull();
        expect(users["U:B"].lastInterfaceAdminEdit).toBe("2025-12-02T00:00:00+08:00");
    });

    it.each([
        ["2026-11-01T08:00:00+08:00", "2026-11-02T08:00:00+08:00", "2026-11-02T08:00:00+08:00"],
        ["2026-12-02T08:01:00+08:00", "2026-11-02T08:00:00+08:00", "2026-12-02T08:01:00+08:00"],
    ])("专项时间取界面和 Widget 的较新一次，与计数一样不限制生成时间上限", (interfaceTime, widgetTime, expected) => {
        const interfaceCommits = { "U:A": [commit(interfaceTime)] };
        const { users } = summarizeHistory(interfaceCommits, { "U:A": [commit(widgetTime)] }, now, interfaceCommits);
        expect(users["U:A"].interface["365d"]).toBe(1);
        expect(users["U:A"].lastInterfaceAdminEdit).toBe(expected);
    });
});
