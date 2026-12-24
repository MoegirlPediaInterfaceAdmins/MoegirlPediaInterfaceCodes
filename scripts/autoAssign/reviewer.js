/* eslint-disable camelcase -- GitHub REST API 参数与响应使用 snake_case */
import console from "#modules/console.js";

export const assignReviewers = async (octokit, repo, config, number) => {
    const request = { ...repo, pull_number: number };
    let pr;
    try {
        const { repository } = await octokit.graphql(`
            query Reviewers($owner: String!, $repo: String!, $number: Int!) {
                repository(owner: $owner, name: $repo) {
                    pullRequest(number: $number) {
                        isDraft
                        state
                        reviewRequests(first: 100) { nodes { asCodeOwner } }
                        suggestedReviewers { reviewer { login } }
                    }
                }
            }
        `, { ...repo, number });
        pr = repository?.pullRequest;
        // 原生 CODEOWNERS 已请求评审则不补派，不解析文件或自行判断归属。
        if (!pr || pr.isDraft || pr.state !== "OPEN" || pr.reviewRequests?.nodes?.some(({ asCodeOwner }) => asCodeOwner)) {
            return;
        }
    } catch (error) {
        console.warn("[autoAssign]", "Cannot query GitHub reviewers:", error.message);
    }

    for (const { reviewer: { login } } of pr?.suggestedReviewers ?? []) {
        try {
            await octokit.rest.pulls.requestReviewers({ ...request, reviewers: [login] });
            return;
        } catch (error) {
            if (![403, 404, 422].includes(error.status)) {
                throw error;
            }
            console.warn("[autoAssign]", `Cannot request ${login}:`, error.message);
        }
    }
    if (config.fallbackTeam) {
        await octokit.rest.pulls.requestReviewers({ ...request, team_reviewers: [config.fallbackTeam] });
    }
};
