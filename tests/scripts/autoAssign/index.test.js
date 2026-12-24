/* eslint-disable camelcase -- GitHub 事件与 REST payload 的字段是 snake_case */
import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { ownersForPath, parseCodeOwners } from "#scripts/autoAssign/codeOwners.js";
import { assignReviewers } from "#scripts/autoAssign/reviewer.js";

const repo = { owner: "Example", repo: "wiki" };
const config = { addReviewers: true, fallbackTeam: "interface-admin", fallbackCandidates: ["alice", "bob"] };
const codeOwners = "/scripts/ @alice\n/widgets/ @bob\n/src/gadgets/DisamAssist/ @carol\n";

const mockApi = ({ files = [{ filename: "src/gadgets/example/one.js", changes: 1 }], source = codeOwners, suggestions = ["alice", "bob"], pr = {}, members = ["alice", "bob", "carol"] } = {}) => {
    const live = { state: "open", draft: false, user: { login: "external" }, head: { sha: "head" }, base: { sha: "base" }, ...pr };
    const get = vi.fn(() => ({ data: live }));
    const getContent = vi.fn(() => ({ data: { type: "file", encoding: "base64", content: Buffer.from(source).toString("base64") } }));
    const graphql = vi.fn(() => ({ repository: { pullRequest: { suggestedReviewers: suggestions.map((login) => ({ reviewer: { login } })) } } }));
    const listFiles = vi.fn();
    const listMembersInOrg = vi.fn();
    const requestReviewers = vi.fn(() => ({ data: {} }));
    const paginate = vi.fn((method) => method === listFiles ? files : members.map((login) => ({ login })));
    const octokit = { graphql, paginate, rest: { pulls: { get, listFiles, requestReviewers }, repos: { getContent }, teams: { listMembersInOrg } } };
    return { octokit, get, graphql, getContent, listFiles, requestReviewers, listMembersInOrg, paginate };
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
    });
});

describe("GitHub suggested reviewers", () => {
    it("按 GitHub 原生推荐顺序只派一人，过滤作者、机器人及非界管", async () => {
        const api = mockApi({
            pr: { user: { login: "External" } },
            members: ["Alice", "bob", "external", "build[bot]"],
            suggestions: ["external", "build[bot]", "outsider", "bob", "ALICE", "alice"],
        });
        await run(api);
        expect(api.graphql).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("suggestedReviewers"), { ...repo, number: 42 });
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it.each(["OWNER", "MEMBER", "COLLABORATOR", "NONE"])("未认领 PR 不按作者身份豁免（%s）", async (association) => {
        const api = mockApi({ pr: { author_association: association }, suggestions: ["bob"] });
        await run(api);
        expect(api.graphql).toHaveBeenCalledOnce();
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("仅已认领文件由 GitHub 原生分配", async () => {
        const api = mockApi({ files: [{ filename: "widgets/zh/example/body.wiki", changes: 4 }] });
        await run(api);
        expect(api.getContent).toHaveBeenCalledWith({ ...repo, ref: "base", path: ".github/CODEOWNERS" });
        expect(api.graphql).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("mixed PR 任一文件已认领则不补派", async () => {
        const api = mockApi({
            files: [{ filename: "scripts/build.js", changes: 150 }, { filename: "src/gadgets/example/one.js", changes: 1 }, { filename: "src/gadgets/example/two.js", changes: 4, status: "added" }],
        });
        await run(api);
        expect(api.paginate).toHaveBeenCalledWith(api.listFiles, { ...request, per_page: 100 });
        expect(api.graphql).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("未认领的混合文件只查询一次 GitHub 推荐", async () => {
        const api = mockApi({
            files: [{ filename: "src/gadgets/example/one.js", changes: 1 }, { filename: "src/gadgets/example/two.js", changes: 4, status: "added" }, { filename: "lock.json", changes: 500 }],
            suggestions: ["bob"],
        });
        await run(api);
        expect(api.paginate).toHaveBeenCalledWith(api.listFiles, { ...request, per_page: 100 });
        expect(api.graphql).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("suggestedReviewers"), { ...repo, number: 42 });
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("只改未认领 lockfile 仍走 GitHub 推荐", async () => {
        const api = mockApi({ source: "", files: [{ filename: "package-lock.json", changes: 500 }], suggestions: ["bob"] });
        await run(api);
        expect(api.graphql).toHaveBeenCalledOnce();
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("重命名的原路径存在 owner 时不补派", async () => {
        const api = mockApi({ files: [{ filename: "new.js", previous_filename: "scripts/old.js", changes: 1 }] });
        await run(api);
        expect(api.graphql).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("已认领 lockfile 仍交给 CODEOWNERS", async () => {
        const api = mockApi({ source: "/lock.json @alice", files: [{ filename: "a.js", changes: 4 }, { filename: "lock.json", changes: 99 }] });
        await run(api);
        expect(api.graphql).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("无推荐时由 Team 兜底", async () => {
        const api = mockApi({ suggestions: [] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("推荐名单只有非界管或作者时按无有效推荐处理", async () => {
        const api = mockApi({ suggestions: ["external", "outsider", "automation[bot]"] });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("GraphQL 查询失败时由 Team 兜底", async () => {
        const api = mockApi();
        api.graphql.mockRejectedValue(new Error("GraphQL unavailable"));
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("个人候选全部请求失败，再尝试 Team，并忽略大小写重复", async () => {
        const api = mockApi({ suggestions: ["ALICE", "alice", "bob"] });
        api.requestReviewers.mockRejectedValueOnce(Object.assign(new Error("422"), { status: 422 }))
            .mockRejectedValueOnce(Object.assign(new Error("403"), { status: 403 }));
        await run(api);
        expect(api.requestReviewers).toHaveBeenNthCalledWith(1, { ...request, reviewers: ["ALICE"] });
        expect(api.requestReviewers).toHaveBeenNthCalledWith(2, { ...request, reviewers: ["bob"] });
        expect(api.requestReviewers).toHaveBeenNthCalledWith(3, { ...request, team_reviewers: ["interface-admin"] });
    });
    it("不存在 .github/CODEOWNERS 时按 GitHub 顺序读取根目录", async () => {
        const api = mockApi({ files: [{ filename: "a.js", changes: 1 }] });
        api.getContent.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }))
            .mockResolvedValueOnce({ data: { type: "file", encoding: "base64", content: Buffer.from("*.js @bob").toString("base64") } });
        await run(api);
        expect(api.getContent).toHaveBeenNthCalledWith(2, { ...repo, ref: "base", path: "CODEOWNERS" });
        expect(api.graphql).not.toHaveBeenCalled();
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
    it("兜底 Team 权限不足时记录告警，不向无关人员派单", async () => {
        const api = mockApi({ suggestions: [] });
        api.requestReviewers.mockRejectedValueOnce(Object.assign(new Error("403"), { status: 403 }));
        await expect(run(api)).resolves.toBeUndefined();
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, team_reviewers: ["interface-admin"] });
    });
    it("已有额外人工 reviewer 不重复分配", async () => {
        const api = mockApi({ pr: { requested_reviewers: [{ login: "bob" }] } });
        await run(api);
        expect(api.requestReviewers).not.toHaveBeenCalled();
        expect(api.graphql).not.toHaveBeenCalled();
    });
    it("已有 bot reviewer 不影响人工推荐", async () => {
        const api = mockApi({ suggestions: ["bob"], pr: { requested_reviewers: [{ login: "review[bot]" }] } });
        await run(api);
        expect(api.requestReviewers).toHaveBeenCalledExactlyOnceWith({ ...request, reviewers: ["bob"] });
    });
    it("请求前发现人工 reviewer 则不补派", async () => {
        const api = mockApi();
        const first = api.get();
        api.get.mockClear().mockReturnValueOnce(first).mockReturnValueOnce({ data: { ...first.data, requested_reviewers: [{ login: "alice" }] } });
        await run(api);
        expect(api.graphql).toHaveBeenCalledOnce();
        expect(api.requestReviewers).not.toHaveBeenCalled();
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
        const api = mockApi({ files: [{ filename: "scripts/build.js", changes: 4 }, { filename: "a.js", changes: 1 }], suggestions: ["alice"], pr: { requested_reviewers: [{ login: "alice" }] } });
        await run(api);
        expect(api.requestReviewers).not.toHaveBeenCalled();
    });
});
