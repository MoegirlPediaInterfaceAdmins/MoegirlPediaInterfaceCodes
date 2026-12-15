import { getApiForSite } from "./api.ts";
import { applicationEligibilityPolicies, type ApplicationEligibilityPolicy, type CountCriterion } from "./applicationEligibilityPolicies.ts";
import type { SiteId } from "./types.ts";

type EligibilityResult = "eligible" | "below" | "unknown";

const ELIGIBILITY_TIMEOUT_MS = 10000;

interface ContributionPage {
    query?: { usercontribs?: { ns?: number }[] };
    "continue"?: { "continue": string; uccontinue: string };
}

interface Counts {
    totals: number[];
    complete: boolean;
}

/**
 * Read only as much of the contribution list as needed to prove a threshold.
 * @param site Wiki whose contributions are counted
 * @param user Applicant or nominee
 * @param criteria Contribution counts to track
 * @param canContinue Whether the eligibility check can still make requests
 * @returns Lower bounds and whether the list was exhausted
 */
const count = async (site: SiteId, user: string, criteria: readonly CountCriterion[], canContinue: () => boolean): Promise<Counts> => {
    const totals = criteria.map(() => 0);
    const namespaces = [...new Set(criteria.flatMap(({ namespaces: scope }) => scope))].join("|");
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
                    return { totals, complete: false };
                }
                for (const [index, criterion] of criteria.entries()) {
                    if (criterion.namespaces.includes(edit.ns)) {
                        totals[index]++;
                    }
                }
            }
            if (!response.continue) {
                return { totals, complete: true };
            }
            if (criteria.some(({ minimum }, index) => totals[index] >= minimum) || response.continue.uccontinue === cursor?.uccontinue) {
                break;
            }
            cursor = response.continue;
        }
    } catch {
        // Network and permission failures are not evidence of ineligibility.
    }
    return { totals, complete: false };
};

/**
 * Check only the public quantitative contribution requirements. Other criteria remain manual.
 * @param policy Configured application policy
 * @param user Applicant or nominee
 * @param canContinue Whether the eligibility check can still make requests
 * @returns Result of the objective count check
 */
const checkCounts = async ({ count: spec }: ApplicationEligibilityPolicy, user: string, canContinue: () => boolean): Promise<EligibilityResult> => {
    if (spec.mode === "allSites") {
        const results = await Promise.all(spec.sites.map(async (criterion) => {
            const { totals, complete } = await count(criterion.site, user, [criterion], canContinue);
            return { passes: totals[0] >= criterion.minimum, complete };
        }));
        if (results.every(({ passes }) => passes)) {
            return "eligible";
        }
        return results.some(({ passes, complete }) => !passes && complete) ? "below" : "unknown";
    }

    const results = await Promise.all(spec.sites.map((site) => count(site, user, spec.alternatives, canContinue)));
    if (spec.alternatives.some(({ minimum }, index) => results.reduce((sum, { totals }) => sum + totals[index], 0) >= minimum)) {
        return "eligible";
    }
    return results.every(({ complete }) => complete) ? "below" : "unknown";
};

/**
 * Bound the overall check, not just individual API requests.
 * @param variant Application type
 * @param user Applicant or nominee
 * @returns The count verdict, or unknown when the deadline expires
 */
const checkApplicationEligibility = async (variant: string, user: string): Promise<EligibilityResult> => {
    const policy = applicationEligibilityPolicies.get(variant);
    if (!policy) {
        return "unknown";
    }
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<EligibilityResult>((resolve) => {
        timer = setTimeout(() => {
            expired = true;
            resolve("unknown");
        }, ELIGIBILITY_TIMEOUT_MS);
    });
    try {
        return await Promise.race([checkCounts(policy, user, () => !expired), timeout]);
    } finally {
        clearTimeout(timer);
    }
};

export { checkApplicationEligibility };
