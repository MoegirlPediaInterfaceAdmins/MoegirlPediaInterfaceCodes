import { getApiForSite } from "./api.ts";
import { APPLICATION_MEMBERSHIP_SOURCE, applicationEligibilityPolicies, type ApplicationEligibilityPolicy, type CountCriterion } from "./applicationEligibilityPolicies.ts";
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
 * Bound a request sequence while allowing its verified progress to survive a timeout.
 * @template T
 * @param run Check to start within the deadline
 * @param onTimeout Result to return when the deadline expires
 * @returns The completed or timed-out result
 */
const withDeadline = async <T>(run: (canContinue: () => boolean) => Promise<T>, onTimeout: () => T): Promise<T> => {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<T>((resolve) => {
        timer = setTimeout(() => {
            expired = true;
            resolve(onTimeout());
        }, ELIGIBILITY_TIMEOUT_MS);
    });
    try {
        return await Promise.race([run(() => !expired), timeout]);
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Read only as much of the contribution list as needed to prove a threshold.
 * @param site Wiki whose contributions are counted
 * @param user Applicant or nominee
 * @param criteria Contribution counts to track
 * @returns Lower bounds and whether the list was exhausted
 */
const count = async (site: SiteId, user: string, criteria: readonly CountCriterion[]): Promise<Counts> => {
    const totals = criteria.map(() => 0);
    const namespaces = [...new Set(criteria.flatMap(({ namespaces: scope }) => scope))].join("|");
    return withDeadline(async (canContinue) => {
        let cursor: ContributionPage["continue"];
        try {
            for (let batch = 0; batch < 16 && canContinue(); batch++) {
                const response = await getApiForSite(site).get({
                    action: "query",
                    list: "usercontribs",
                    ucuser: user,
                    ucnamespace: namespaces,
                    ucprop: "ids|title",
                    uclimit: "max",
                    formatversion: 2,
                    ...cursor,
                }) as ContributionPage;
                if (!canContinue() || !Array.isArray(response.query?.usercontribs)) {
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
    }, () => ({ totals, complete: false }));
};

/**
 * Check only the public quantitative contribution requirements. Other criteria remain manual.
 * @param policy Configured application policy
 * @param user Applicant or nominee
 * @returns Result of the objective count check
 */
const checkCounts = async ({ count: spec }: ApplicationEligibilityPolicy, user: string): Promise<EligibilityResult> => {
    if (!spec) {
        return "eligible";
    }
    if (spec.mode === "allSites") {
        const results = await Promise.all(spec.sites.map(async (criterion) => {
            const { totals, complete } = await count(criterion.site, user, [criterion]);
            return { passes: totals[0] >= criterion.minimum, complete };
        }));
        if (results.every(({ passes }) => passes)) {
            return "eligible";
        }
        return results.some(({ passes, complete }) => !passes && complete) ? "below" : "unknown";
    }

    const results = await Promise.all(spec.sites.map((site) => count(site, user, spec.alternatives)));
    if (spec.alternatives.some(({ minimum }, index) => results.reduce((sum, { totals }) => sum + totals[index], 0) >= minimum)) {
        return "eligible";
    }
    return results.every(({ complete }) => complete) ? "below" : "unknown";
};

/**
 * Check visible contribution counts.
 * @param variant Application type
 * @param user Applicant or nominee
 * @returns Whether the configured counts could be verified
 */
const checkApplicationEligibility = async (variant: string, user: string): Promise<EligibilityResult> => {
    const policy = applicationEligibilityPolicies.get(variant);
    return policy ? checkCounts(policy, user) : "unknown";
};

/**
 * Check current membership against the official JSON lists, never assuming missing lists are empty.
 * @param policy Configured membership criterion
 * @param user Applicant or nominee
 * @param currentUserGroups Authoritative groups for the current applicant only, if available
 * @returns Whether the group criterion can be confirmed
 */
const checkApplicationMembership = async (
    policy: ApplicationEligibilityPolicy["membership"],
    user: string,
    currentUserGroups: readonly string[],
): Promise<EligibilityResult> => {
    if (!policy) {
        return "eligible";
    }
    if (policy.currentUserFallback !== undefined && currentUserGroups.includes(policy.currentUserFallback)) {
        return "eligible";
    }
    return withDeadline<EligibilityResult>(async () => {
        try {
            const response = await getApiForSite("zh").get({
                action: "query",
                prop: "revisions",
                titles: APPLICATION_MEMBERSHIP_SOURCE,
                rvprop: "content",
                rvslots: "main",
                formatversion: 2,
            }) as { query?: { pages?: { revisions?: { slots?: { main?: { content?: string } } }[] }[] } };
            const content = response.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content;
            if (typeof content !== "string") {
                return "unknown";
            }
            const parsed: unknown = JSON.parse(content);
            if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
                return "unknown";
            }
            const lists = parsed as Record<string, unknown>;
            let complete = true;
            for (const group of policy.groups) {
                const members = Object.hasOwn(lists, group) ? lists[group] : undefined;
                if (!Array.isArray(members) || !members.every((member) => typeof member === "string")) {
                    // This one group is not always listed; only the current, logged-in zh applicant can use their own groups.
                    if (group !== policy.currentUserFallback || currentUserGroups.length === 0) {
                        complete = false;
                    }
                    continue;
                }
                if (members.includes(user.replace(/_/g, " "))) {
                    return "eligible";
                }
            }
            return complete ? "below" : "unknown";
        } catch {
            return "unknown";
        }
    }, () => "unknown");
};

export { checkApplicationEligibility, checkApplicationMembership };
