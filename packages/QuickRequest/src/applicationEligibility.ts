import { getApiForSite } from "./api.ts";
import type { SiteId } from "./types.ts";

type EligibilityResult = "eligible" | "below" | "unknown";
type SupportedVariant = "techEditor" | "patroller" | "sysop";

const ELIGIBILITY_TIMEOUT_MS = 10000;

interface ContributionPage {
    query?: { usercontribs?: { ns?: number }[] };
    "continue"?: { "continue": string; uccontinue: string };
}

interface Counts {
    total: number;
    modules: number;
    complete: boolean;
}

/**
 * Read only as much of the contribution list as needed to prove a threshold.
 * @param site Wiki whose contributions are counted
 * @param user Applicant or nominee
 * @param namespaces Eligible namespaces
 * @param goal First passing count
 * @param canContinue Whether the eligibility check can still make requests
 * @param moduleGoal Optional alternate module threshold
 * @returns Lower bounds and whether the list was exhausted
 */
const count = async (site: SiteId, user: string, namespaces: string, goal: number, canContinue: () => boolean, moduleGoal = Infinity): Promise<Counts> => {
    let total = 0;
    let modules = 0;
    let cursor: ContributionPage["continue"];
    try {
        for (let batch = 0; batch < 16 && canContinue(); batch++) {
            const response = await getApiForSite(site).get({
                action: "query",
                list: "usercontribs",
                ucuser: user,
                ucnamespace: namespaces,
                ucprop: "ids|title",
                uclimit: 50,
                formatversion: 2,
                ...cursor,
            }) as ContributionPage;
            if (!Array.isArray(response.query?.usercontribs)) {
                break;
            }
            for (const edit of response.query.usercontribs) {
                if (typeof edit.ns !== "number") {
                    return { total, modules, complete: false };
                }
                total++;
                if (edit.ns === 828) {
                    modules++;
                }
            }
            if (!response.continue) {
                return { total, modules, complete: true };
            }
            if (total >= goal || modules >= moduleGoal || response.continue.uccontinue === cursor?.uccontinue) {
                break;
            }
            cursor = response.continue;
        }
    } catch {
        // Network and permission failures are not evidence of ineligibility.
    }
    return { total, modules, complete: false };
};

/**
 * Check only the public quantitative contribution requirements. Other criteria remain manual.
 * @param variant Application type
 * @param user Applicant or nominee
 * @param canContinue Whether the eligibility check can still make requests
 * @returns Result of the objective count check
 */
const checkCounts = async (variant: SupportedVariant, user: string, canContinue: () => boolean): Promise<EligibilityResult> => {
    if (variant !== "techEditor") {
        const zhGoal = variant === "sysop" ? 601 : 201;
        const commonsGoal = variant === "sysop" ? 51 : 26;
        const [zh, commons] = await Promise.all([
            count("zh", user, "0|10|14", zhGoal, canContinue),
            count("commons", user, "6|14", commonsGoal, canContinue),
        ]);
        if (zh.total >= zhGoal && commons.total >= commonsGoal) {
            return "eligible";
        }
        return zh.complete && zh.total < zhGoal || commons.complete && commons.total < commonsGoal ? "below" : "unknown";
    }
    const [zh, commons] = await Promise.all([
        count("zh", user, "10|828", 201, canContinue, 51),
        count("commons", user, "10|828", 201, canContinue, 51),
    ]);
    if (zh.total + commons.total >= 201 || zh.modules + commons.modules >= 51) {
        return "eligible";
    }
    return zh.complete && commons.complete ? "below" : "unknown";
};

/**
 * Bound the overall check, not just individual API requests.
 * @param variant Application type
 * @param user Applicant or nominee
 * @returns The count verdict, or unknown when the deadline expires
 */
const checkApplicationEligibility = async (variant: SupportedVariant, user: string): Promise<EligibilityResult> => {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<EligibilityResult>((resolve) => {
        timer = setTimeout(() => {
            expired = true;
            resolve("unknown");
        }, ELIGIBILITY_TIMEOUT_MS);
    });
    try {
        return await Promise.race([checkCounts(variant, user, () => !expired), timeout]);
    } finally {
        clearTimeout(timer);
    }
};

export { checkApplicationEligibility };
