/* eslint-disable camelcase -- GitHub REST API 参数与响应使用 snake_case */
import console from "#modules/console.js";
import { ownersForPath, parseCodeOwners } from "./codeOwners.js";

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

// GitHub 根据提交历史和过往评审提供推荐。保持原生列表顺序，只保留界管候选，
// 且对大小写不敏感并去重；不自行定义历史评分算法。
const suggestedReviewers = async (octokit, repo, number, candidates) => {
    if (candidates.size === 0) {
        return [];
    }
    try {
        const { repository } = await octokit.graphql(`
            query SuggestedReviewers($owner: String!, $repo: String!, $number: Int!) {
                repository(owner: $owner, name: $repo) {
                    pullRequest(number: $number) {
                        suggestedReviewers {
                            reviewer { login }
                        }
                    }
                }
            }
        `, { ...repo, number });
        const eligible = new Set([...candidates].map((login) => login.toLowerCase()));
        const result = [];
        for (const { reviewer } of repository?.pullRequest?.suggestedReviewers ?? []) {
            const login = reviewer?.login;
            if (login && eligible.delete(login.toLowerCase())) {
                result.push(login);
            }
        }
        return result;
    } catch (error) {
        console.warn("[autoAssign]", "Cannot fetch suggested reviewers:", error.message);
        return [];
    }
};

export const assignReviewers = async (octokit, repo, config, number) => {
    const request = { ...repo, pull_number: number };
    const { data: pr } = await octokit.rest.pulls.get(request);
    const author = pr.user?.login;
    if (pr.draft || pr.state !== "open" || !author) {
        return;
    }
    const rules = await readCodeOwners(octokit, repo, pr.base.sha);
    const files = await octokit.paginate(octokit.rest.pulls.listFiles, { ...request, per_page: 100 });
    // 对移动的文件，新旧路径分别匹配。任一文件已有 owner 即将整个 PR 交给 GitHub，
    // 即使同一 PR 另有未认领或忽略文件，也不补派，不依赖原生 reviewer 是否已显示。
    const changed = files.flatMap(({ filename, previous_filename: previous }) =>
        [...new Set([filename, previous].filter(Boolean))]);
    if (changed.some((path) => ownersForPath(rules, path).length > 0)) {
        return;
    }
    const ignored = new Set(config.ignoreFiles ?? []);
    if (!changed.some((path) => !ignored.has(path))) {
        return;
    }

    // 已有 reviewer 时保留人工选择或前一次分派结果。
    const hasReviewer = ({ requested_reviewers: reviewers = [], requested_teams: teams = [] }) =>
        reviewers.some(({ login }) => !login.endsWith("[bot]")) || teams.length > 0;
    if (hasReviewer(pr)) {
        return;
    }

    const candidates = await eligibleCandidates(octokit, repo, config, author);
    const recommended = await suggestedReviewers(octokit, repo, number, candidates);

    // 查询推荐后再读取 PR 状态。CODEOWNERS 是否覆盖路径不依赖这次读取的时序。
    const { data: latest } = await octokit.rest.pulls.get(request);
    if (latest.state !== "open" || latest.draft || latest.head.sha !== pr.head.sha || latest.base.sha !== pr.base.sha || hasReviewer(latest)) {
        return;
    }
    for (const login of recommended) {
        try {
            await octokit.rest.pulls.requestReviewers({ ...request, reviewers: [login] });
            console.info("[autoAssign]", "Selected suggested reviewer:", login);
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
