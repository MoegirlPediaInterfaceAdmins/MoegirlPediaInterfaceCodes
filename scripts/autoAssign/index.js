import console, { dump } from "#modules/console.js";
import exitIf from "#modules/exitIf.js";
import yamlModule from "#modules/yamlModule.js";
import { isInGithubActions, octokit, octokitBaseOptions } from "#modules/octokit.js";
import readWorkflowEvent from "#modules/workflowEvent.js";

exitIf(!isInGithubActions, "Not in github actions, exit.");
const event = await readWorkflowEvent();
const { action, number, pull_request: { draft } = {} } = event;
// draft PR 创建时即以 opened 触发，但 GitHub 拒绝对 draft PR 请求评审（422），
// 必须等 ready_for_review 再指派；draft 守卫因此放在 action 判断之前，两种触发都会被拦截
exitIf(draft === true, "The pull request is a draft, exit.");
exitIf(action !== "opened" && action !== "ready_for_review", "The pull request action is not `opened` or `ready_for_review`, exit.");
exitIf(typeof number !== "number", "The number of the pull request is not `number`, exit.");

const config = await yamlModule.readFile(".github/maintainers.yaml");
dump("config:", config);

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
                        reviewRequests(first: 100) { nodes { asCodeOwner requestedReviewer { ... on User { login } } } }
                        suggestedReviewers { reviewer { login } }
                    }
                }
            }
        `, { ...octokitBaseOptions, number });
        pr = repository?.pullRequest;
        dump("GitHub reviewer data:", JSON.stringify(pr, null, 2));
        // 原生 CODEOWNERS 已请求评审则不补派，不解析文件或自行判断归属。
        if (!pr || pr.isDraft || pr.state !== "OPEN" || pr.reviewRequests?.nodes?.some((request) => request?.asCodeOwner)) {
            console.info("[autoAssign]", "Skipping reviewer assignment.");
            return;
        }
    } catch (error) {
        console.warn("[autoAssign]", "Cannot query GitHub reviewers:", error.message);
    }

    const author = event.pull_request.user.login;
    // draft 期间可能已有人手动请求过评审人，转 ready 时会再触发一次；已被请求的人不再重复请求，
    // 以免 GitHub 拒绝这条请求时，同一条请求里的其他人也收不到请求
    const requested = new Set((pr?.reviewRequests?.nodes ?? []).map((node) => node?.requestedReviewer?.login));
    const isEligible = (login) => login !== author && !requested.has(login) && (config.admins.includes(login) || config.writers.includes(login));
    const reviewers = (pr?.suggestedReviewers ?? [])
        .map((item) => item?.reviewer?.login)
        .filter(isEligible);
    const selected = reviewers.length ? reviewers : config.admins.filter(isEligible);
    if (selected.length === 0) {
        console.info("[autoAssign]", "No eligible reviewer, skip.");
        return;
    }
    console.info("[autoAssign]", reviewers.length ? "Requesting suggested reviewers:" : "Requesting fallback reviewers:", selected);
    await octokit.rest.pulls.requestReviewers({ ...request, reviewers: selected });
};

await assignReviewers();
console.info("Done.");
process.exit(0);
