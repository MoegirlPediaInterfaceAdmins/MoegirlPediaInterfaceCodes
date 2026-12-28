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
    const isEligible = (login) => login !== author && (config.admins.includes(login) || config.writers.includes(login));
    const suggested = (pr?.suggestedReviewers ?? [])
        .map((item) => item?.reviewer?.login)
        .filter(isEligible);
    // 先按原规则决定用推荐名单还是兜底名单，再排除已被请求的人：如果把排除放进 isEligible，
    // 「推荐的人都被请求过」会被当成「没有推荐」，转而请求两位 admin。
    // draft 期间可能已有人手动请求过评审人，转 ready 时会再触发一次；重复请求实测返回 201，
    // 但这个接口会触发通知，所以不再重复请求。过滤后为空说明该来的人都已被请求
    const requested = new Set((pr?.reviewRequests?.nodes ?? []).map((node) => node?.requestedReviewer?.login));
    const selected = (suggested.length ? suggested : config.admins.filter(isEligible)).filter((login) => !requested.has(login));
    if (selected.length === 0) {
        console.info("[autoAssign]", "No eligible reviewer, skip.");
        return;
    }
    console.info("[autoAssign]", suggested.length ? "Requesting suggested reviewers:" : "Requesting fallback reviewers:", selected);
    await octokit.rest.pulls.requestReviewers({ ...request, reviewers: selected });
};

await assignReviewers();
console.info("Done.");
process.exit(0);
