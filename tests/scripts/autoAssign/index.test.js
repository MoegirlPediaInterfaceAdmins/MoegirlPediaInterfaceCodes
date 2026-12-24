/* eslint-disable camelcase -- GitHub 事件与 REST payload 的字段是 snake_case */
import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { ownersForPath, parseCodeOwners } from "#scripts/autoAssign/codeOwners.js";
import { assignReviewers, modulePath, rankReviewers } from "#scripts/autoAssign/reviewer.js";

const repo = { owner: "Example", repo: "wiki" };
const config = { addReviewers: true, fallbackTeam: "interface-admin", fallbackCandidates: ["alice", "bob"], ignoreFiles: ["lock.json"] };
const codeOwners = "/scripts/ @alice\n/widgets/ @bob\n/src/gadgets/DisamAssist/ @carol\n";

const historyCommit = (sha, login, message = "fix: change", date = "2026-12-24T00:00:00Z") => ({
    sha,
    author: { login },
    commit: { author: { date }, message },
});
const mockApi = ({ permission = "read", files = [{ filename: "src/gadgets/example/one.js", changes: 1 }], source = codeOwners, histories = [historyCommit("a", "alice"), historyCommit("b", "bob")], pr = {}, members = ["alice", "bob", "carol"] } = {}) => {
    const live = { state: "open", draft: false, user: { login: "external" }, head: { sha: "head" }, base: { sha: "base" }, ...pr };
    const get = vi.fn(() => ({ data: live }));
    const getCollaboratorPermissionLevel = vi.fn(() => ({ data: { permission } }));
    const getContent = vi.fn(() => ({ data: { type: "file", encoding: "base64", content: Buffer.from(source).toString("base64") } }));
    const listCommits = vi.fn(() => ({ data: histories }));
    const listFiles = vi.fn();
    const listMembersInOrg = vi.fn();
    const requestReviewers = vi.fn(() => ({ data: {} }));
    const paginate = vi.fn((method) => method === listFiles ? files : members.map((login) => ({ login })));
    const octokit = { paginate, rest: { pulls: { get, listFiles, requestReviewers }, repos: { getContent, getCollaboratorPermissionLevel, listCommits }, teams: { listMembersInOrg } } };
    return { octokit, get, getCollaboratorPermissionLevel, getContent, listCommits, listFiles, requestReviewers, listMembersInOrg, paginate };
};
const run = (api) => assignReviewers(api.octokit, repo, config, 42);
const request = { ...repo, pull_number: 42 };

describe("CODEOWNERS", () => {
    it("遵循最后匹配、大小写、递归目录与 docs/* 单层规则", () => {
        const rules = parseCodeOwners("* @default\n/docs/ @docs\ndocs/* @direct @second # comment\n/docs/private\n**/logs @logs\n*.go docs@example.com\n/Case/ @case\n");
        expect(ownersForPath(rules, "docs/getting-started.md")).toEqual(["@direct", "@second"]);
        expect(ownersForPath(rules, "docs/build-app/troubleshooting.md")).toEqual(["@docs"]);
        expect(ownersForPath(rules, "docs/private/x.md")).toEqual([]);
        expect(ownersForPath(rules, "a/b/logs/file")).toEqual(["@logs"]);
        expect(ownersForPath(rules, "a/x.go")).toEqual(["docs@example.com"]);
        expect(ownersForPath(rules, "case/x")).toEqual(["@default"]);
        expect(ownersForPath(rules, "Case/x")).toEqual(["@case"]);
    });
    it("依赖清单与贡献者信息未固定认领", async () => {
        const rules = parseCodeOwners(await readFile(new URL("../../../.github/CODEOWNERS", import.meta.url), "utf8"));
        for (const path of ["package.json", "package-lock.json", "src/package.json", ".npmrc", ".mailmap"]) {
            expect(ownersForPath(rules, path)).toEqual([]);
        }
        expect(ownersForPath(rules, "scripts/autoAssign/reviewer.js")).toEqual(["@AnnAngela"]);
        expect(ownersForPath(rules, "widgets/zh/Music163/style.css")).toEqual(["@lovelyCARDINAL"]);
    });
    it("支持实际拟定的工程基建规则及跨模块目录", () => {
        const rules = parseCodeOwners("/tsconfig*.json @alice\n/src/gadgets/lib*/ @bob\n");
        expect(ownersForPath(rules, "tsconfig.production.json")).toEqual(["@alice"]);
        expect(ownersForPath(rules, "src/gadgets/libStandardMessages/a.js")).toEqual(["@bob"]);
        expect(ownersForPath(rules, "src/tsconfig.json")).toEqual([]);
        expect(modulePath("src/gadgets/foo/a.js")).toBe("src/gadgets/foo");
        expect(modulePath("packages/foo/src/index.ts")).toBe("packages/foo");
        expect(modulePath("widgets/zh/Music163/style.css")).toBe("widgets/zh/Music163");
        expect(modulePath("widgets/commons/Upload/body.wiki")).toBe("widgets/commons/Upload");
    });
});

describe("reviewer scoring", () => {
    it("同一提交去重，排除自动生成与 PR 作者，近期贡献优先", () => {
        const a = historyCommit("1", "alice", "fix: old", "2025-01-01");
        const b = historyCommit("2", "bob");
        expect(rankReviewers([[a, b, historyCommit("3", "alice", "auto: generated"), historyCommit("4", "external")], [a, a]], new Set(["alice", "bob"]), Date.parse("2026-12-24"))).toEqual(["bob", "alice"]);
    });
    it.each(["admin", "maintain", "write"])("拥有 %s 权限则只依赖原生 CODEOWNERS", async (permission) => {
        const api = mockApi({ permission });
        await run(api);
        expect(api.getCollaboratorPermissionLevel).toHaveBeenCalledWith({ ...repo, username: "external" });
        expect(api.listCommits).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it.each([403, 404, 500])("权限查询失败（%s）时按无 write 权限处理", async (status) => {
        const api = mockApi({ histories: [historyCommit("a", "bob")] });
        api.getCollaboratorPermissionLevel.mockRejectedValue(Object.assign(new Error(String(status)), { status }));
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("未知权限也继续评分", async () => {
        const api = mockApi({ permission: "unknown", histories: [historyCommit("a", "bob")] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("存在 CODEOWNERS 时不查询作者权限", async () => {
        const api = mockApi({ files: [{ filename: "widgets/zh/example/body.wiki", changes: 4 }] });
        api.getCollaboratorPermissionLevel.mockRejectedValue(new Error("403"));
        await run(api);
        expect(api.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("仅已认领文件由 GitHub 原生分配", async () => {
        const api = mockApi({ files: [{ filename: "widgets/zh/example/body.wiki", changes: 4 }] });
        await run(api);
        expect(api.getContent).toHaveBeenCalledWith({ ...repo, ref: "base", path: ".github/CODEOWNERS" });
        expect(api.requestReviewers).not.toHaveBeenCalled();
        expect(api.listCommits).not.toHaveBeenCalled();
    });
    it.each(["none", "read", "write"])("mixed PR 任一文件已认领则不查询历史（作者权限 %s）", async (permission) => {
        const api = mockApi({
            permission,
            files: [{ filename: "scripts/build.js", changes: 150 }, { filename: "src/gadgets/example/one.js", changes: 1 }, { filename: "src/gadgets/example/two.js", changes: 4, status: "added" }],
            histories: [historyCommit("x", "bob")],
        });
        await run(api);
        expect(api.paginate).toHaveBeenCalledWith(api.listFiles, { ...request, per_page: 100 });
        expect(api.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
        expect(api.listCommits).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("全部未认领时目录合并并支持新增文件、忽略噪音", async () => {
        const api = mockApi({
            files: [{ filename: "src/gadgets/example/one.js", changes: 1 }, { filename: "src/gadgets/example/two.js", changes: 4, status: "added" }, { filename: "lock.json", changes: 500 }],
            histories: [historyCommit("x", "bob")],
        });
        await run(api);
        expect(api.paginate).toHaveBeenCalledWith(api.listFiles, { ...request, per_page: 100 });
        expect(api.listCommits).toHaveBeenCalledExactlyOnceWith({ ...repo, path: "src/gadgets/example", sha: "base", per_page: 15 });
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("未认领 Widget 按站点与名称分别聚合历史", async () => {
        const api = mockApi({
            source: "",
            files: [
                { filename: "widgets/zh/Music163/style.css", changes: 3 },
                { filename: "widgets/zh/Music163/body.wiki", changes: 2 },
                { filename: "widgets/zh/AppleMusic/style.css", changes: 4 },
                { filename: "widgets/commons/Upload/body.wiki", changes: 1 },
            ],
        });
        await run(api);
        expect(api.listCommits).toHaveBeenCalledTimes(3);
        for (const path of ["widgets/zh/Music163", "widgets/zh/AppleMusic", "widgets/commons/Upload"]) {
            expect(api.listCommits).toHaveBeenCalledWith({ ...repo, path, sha: "base", per_page: 15 });
        }
    });
    it("即使已认领文件位于忽略清单也仍然交给 CODEOWNERS", async () => {
        const api = mockApi({ source: "/lock.json @alice", files: [{ filename: "a.js", changes: 4 }, { filename: "lock.json", changes: 99 }] });
        await run(api);
        expect(api.listCommits).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("无匹配历史时由 Team 兜底", async () => {
        const api = mockApi({ histories: [] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("没有仓库权限的外部贡献者也走评分", async () => {
        const api = mockApi({ permission: "none", histories: [historyCommit("a", "bob")] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("不存在 .github/CODEOWNERS 时按 GitHub 顺序读取根目录", async () => {
        const api = mockApi({ files: [{ filename: "a.js", changes: 1 }] });
        api.getContent.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }))
            .mockResolvedValueOnce({ data: { type: "file", encoding: "base64", content: Buffer.from("*.js @bob").toString("base64") } });
        await run(api);
        expect(api.getContent).toHaveBeenNthCalledWith(2, { ...repo, ref: "base", path: "CODEOWNERS" });
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("兜底 Team 权限不足时记录告警，不向无关人员派单", async () => {
        const api = mockApi({ histories: [] });
        api.requestReviewers.mockRejectedValueOnce(Object.assign(new Error("403"), { status: 403 }));
        await expect(run(api)).resolves.toBeUndefined();
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("已有额外人工 reviewer 不重复分配", async () => {
        const api = mockApi({ pr: { requested_reviewers: [{ login: "bob" }] } });
        await run(api);
        expect(api.requestReviewers).not.toHaveBeenCalled();
        expect(api.listCommits).not.toHaveBeenCalled();
    });
    it("Team 读取失败使用静态候选，请求个人失败尝试下一位", async () => {
        const api = mockApi();
        api.paginate.mockImplementation((method) => {
            if (method === api.listMembersInOrg) {
                throw new Error("403");
            }
            return [{ filename: "a.js", changes: 1 }];
        });
        api.requestReviewers.mockRejectedValueOnce(Object.assign(new Error("422"), { status: 422 }));
        await run(api);
        expect(api.requestReviewers).toHaveBeenNthCalledWith(1, { ...request, reviewers: ["alice"] });
        expect(api.requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["bob"] });
    });
    it("对 CODEOWNERS 所有者的请求已存在时不再补派", async () => {
        const api = mockApi({ files: [{ filename: "scripts/build.js", changes: 4 }, { filename: "a.js", changes: 1 }], histories: [historyCommit("a", "alice")], pr: { requested_reviewers: [{ login: "alice" }] } });
        await run(api);
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
});
