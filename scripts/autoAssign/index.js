import console, { dump } from "#modules/console.js";
import exitIf from "#modules/exitIf.js";
import yamlModule from "#modules/yamlModule.js";
import { isInGithubActions, octokit, octokitBaseOptions } from "#modules/octokit.js";
import readWorkflowEvent from "#modules/workflowEvent.js";

exitIf(!isInGithubActions, "Not in github actions, exit.");
const event = await readWorkflowEvent();
const { action, number, pull_request: { draft } = {} } = event;
// draft PR 创建时即以 opened 触发，但 GitHub 拒绝对 draft PR 请求评审（422），
// 必须等 ready_for_review 再指派。
exitIf(draft === true, "The pull request is a draft, exit.");
exitIf(action !== "opened" && action !== "ready_for_review", "The pull request action is not `opened` or `ready_for_review`, exit.");
exitIf(typeof number !== "number", "The number of the pull request is not `number`, exit.");

const config = await yamlModule.readFile(".github/auto_assign.yaml");
dump("config:", config);
exitIf(!config.addReviewers, "config.addReviewers is false, exit.");

const assignReviewers = async () => {
    const request = { ...octokitBaseOptions, pull_number: number };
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
        `, { ...octokitBaseOptions, number });
        pr = repository?.pullRequest;
        // 原生 CODEOWNERS 已请求评审则不补派，不解析文件或自行判断归属。
        if (!pr || pr.isDraft || pr.state !== "OPEN" || pr.reviewRequests?.nodes?.some((request) => request?.asCodeOwner)) {
            return;
        }
    } catch (error) {
        console.warn("[autoAssign]", "Cannot query GitHub reviewers:", error.message);
    }

    let assigned = 0;
    for (const item of pr?.suggestedReviewers ?? []) {
        const login = item?.reviewer?.login;
        if (!login) {
            continue;
        }
        try {
            const { data: { permission } } = await octokit.rest.repos.getCollaboratorPermissionLevel({ ...octokitBaseOptions, username: login });
            if (!["write", "admin"].includes(permission)) {
                continue;
            }
            await octokit.rest.pulls.requestReviewers({ ...request, reviewers: [login] });
            if (++assigned === 2) {
                return;
            }
        } catch (error) {
            if (![403, 404, 422].includes(error.status)) {
                throw error;
            }
            console.warn("[autoAssign]", `Cannot request ${login}:`, error.message);
        }
    }
    if (!assigned) {
        await octokit.rest.pulls.requestReviewers({ ...request, reviewers: config.fallbackReviewers });
    }
};

await assignReviewers();
console.info("Done.");
process.exit(0);
