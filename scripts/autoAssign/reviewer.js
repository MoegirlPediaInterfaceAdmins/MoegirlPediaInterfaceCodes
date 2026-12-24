/* eslint-disable camelcase -- GitHub REST API 参数与响应使用 snake_case */
import console from "#modules/console.js";
import { ownersForPath, parseCodeOwners } from "./codeOwners.js";

const privilegedPermissions = new Set(["admin", "maintain", "write", "push"]);
const autoCommit = /^(?:auto|chore\(release\))(?:\([^)]*\))?:/i;
const dayMs = 86400000;

// 一个 Gadget/Package/Widget 按一个模块查询，其他路径按文件查询，新增文件也有模块历史。
export const modulePath = (filename) => /^(src\/gadgets\/[^/]+|packages\/[^/]+|widgets\/[^/]+)\//.exec(filename)?.[1] ?? filename;

export const rankReviewers = (histories, candidates, now = Date.now()) => {
    const scores = new Map();
    const seen = new Set();
    for (const commits of histories) {
        for (const { sha, author, commit } of commits) {
            const login = author?.login;
            if (!sha || seen.has(sha) || !candidates.has(login) || login.endsWith("[bot]") || autoCommit.test(commit?.message ?? "")) {
                continue;
            }
            seen.add(sha);
            const time = Date.parse(commit?.author?.date ?? "");
            const age = Number.isFinite(time) ? Math.max(0, (now - time) / dayMs) : 365;
            scores.set(login, (scores.get(login) ?? 0) + 1 / (1 + age / 90));
        }
    }
    return [...scores].sort(([a, scoreA], [b, scoreB]) => scoreB - scoreA || a.localeCompare(b)).map(([login]) => login);
};

const readCodeOwners = async (octokit, repo, sha) => {
    for (const path of [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"]) {
        try {
            const { data } = await octokit.rest.repos.getContent({ ...repo, path, ref: sha });
            if (data.type !== "file" || data.encoding !== "base64") {
                throw new Error(`Unsupported CODEOWNERS content: ${path}`);
            }
            return parseCodeOwners(Buffer.from(data.content, "base64").toString("utf8"));
        } catch (error) {
            if (error.status !== 404) {
                throw error;
            }
        }
    }
    return [];
};

const eligibleCandidates = async (octokit, repo, config, author) => {
    let logins = config.fallbackCandidates ?? [];
    if (config.fallbackTeam) {
        try {
            const members = await octokit.paginate(octokit.rest.teams.listMembersInOrg, {
                org: repo.owner,
                team_slug: config.fallbackTeam,
                per_page: 100,
            });
            logins = members.map(({ login }) => login);
        } catch (error) {
            console.warn("[autoAssign]", "Cannot read team members:", error.message);
        }
    }
    return new Set(logins.filter((login) => login && login.toLowerCase() !== author.toLowerCase() && !login.endsWith("[bot]")));
};

export const assignReviewers = async (octokit, repo, config, number) => {
    const request = { ...repo, pull_number: number };
    const { data: pr } = await octokit.rest.pulls.get(request);
    const author = pr.user?.login;
    if (pr.draft || pr.state !== "open" || !author) {
        return;
    }
    // 不使用 author_association（MEMBER 可能只有 read/triage）。
    // 权限查询失败不能擅自将维护者当成外部贡献者。
    try {
        const { data } = await octokit.rest.repos.getCollaboratorPermissionLevel({ ...repo, username: author });
        if (privilegedPermissions.has(data.permission) || privilegedPermissions.has(data.role_name)) {
            return;
        }
        if (!["none", "read", "triage"].includes(data.permission)) {
            console.warn("[autoAssign]", "Unknown author permission, skip:", data.permission);
            return;
        }
    } catch (error) {
        console.warn("[autoAssign]", "Cannot determine author permission, skip:", error.message);
        return;
    }

    const rules = await readCodeOwners(octokit, repo, pr.base.sha);
    const files = await octokit.paginate(octokit.rest.pulls.listFiles, { ...request, per_page: 100 });
    const ignored = new Set(config.ignoreFiles ?? []);
    // 对移动的文件，新旧路径分别匹配；只对未认领路径评分。
    const changed = files.flatMap(({ filename, previous_filename: previous, changes }) =>
        [...new Set([filename, previous].filter(Boolean))].map((path) => ({ path, changes })));
    const allOwners = new Set(changed.flatMap(({ path }) => ownersForPath(rules, path)).map((owner) => owner.toLowerCase()));
    const uncovered = changed.filter(({ path }) => !ignored.has(path) && ownersForPath(rules, path).length === 0);
    if (uncovered.length === 0) {
        return;
    }

    // 已有非 CODEOWNERS 的 reviewer 时保留人工选择或前一次补派结果。
    const hasExtraReviewer = ({ requested_reviewers: reviewers = [], requested_teams: teams = [] }) =>
        reviewers.some(({ login }) => !login.endsWith("[bot]") && !allOwners.has(`@${login.toLowerCase()}`))
        || teams.some(({ slug }) => !allOwners.has(`@${repo.owner.toLowerCase()}/${slug.toLowerCase()}`));
    if (hasExtraReviewer(pr)) {
        return;
    }

    const candidates = await eligibleCandidates(octokit, repo, config, author);
    const modules = new Map();
    for (const { path, changes } of uncovered) {
        const module = modulePath(path);
        modules.set(module, (modules.get(module) ?? 0) + changes);
    }
    const targets = candidates.size === 0 ? [] : [...modules].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
    const histories = await Promise.all(targets.map(async ([path]) => {
        try {
            const { data } = await octokit.rest.repos.listCommits({ ...repo, path, sha: pr.base.sha, per_page: 15 });
            return data;
        } catch (error) {
            console.warn("[autoAssign]", `Cannot inspect ${path}:`, error.message);
            return [];
        }
    }));
    const ranked = rankReviewers(histories, candidates);

    // 历史查询后再读取 PR 状态。CODEOWNERS 是否覆盖路径不依赖这次读取的时序。
    const { data: latest } = await octokit.rest.pulls.get(request);
    if (latest.state !== "open" || latest.draft || latest.head.sha !== pr.head.sha || latest.base.sha !== pr.base.sha || hasExtraReviewer(latest)) {
        return;
    }
    const pending = new Set((latest.requested_reviewers ?? []).map(({ login }) => login.toLowerCase()));
    for (const login of ranked) {
        if (pending.has(login.toLowerCase())) {
            return; // 评分最高者已经由 CODEOWNERS 或其他途径请求。
        }
        try {
            await octokit.rest.pulls.requestReviewers({ ...request, reviewers: [login] });
            console.info("[autoAssign]", "Selected reviewer by history:", login);
            return;
        } catch (error) {
            if (![403, 404, 422].includes(error.status)) {
                throw error;
            }
            console.warn("[autoAssign]", `Cannot request ${login}:`, error.message);
        }
    }
    if (config.fallbackTeam) {
        try {
            await octokit.rest.pulls.requestReviewers({ ...request, team_reviewers: [config.fallbackTeam] });
            console.info("[autoAssign]", "Requested fallback team:", config.fallbackTeam);
            return;
        } catch (error) {
            if (![403, 404, 422].includes(error.status)) {
                throw error;
            }
            console.warn("[autoAssign]", "Cannot request fallback team:", error.message);
        }
    }
};
