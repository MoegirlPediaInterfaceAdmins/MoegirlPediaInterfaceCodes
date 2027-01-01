import type { SiteId } from "./types.ts";

interface CountCriterion {
    namespaces: readonly number[];
    /** Minimum inclusive count. */
    minimum: number;
}

interface ApplicationEligibilityPolicy {
    count?:
        | { mode: "allSites"; sites: readonly (CountCriterion & { site: SiteId })[] }
        | { mode: "anyCombined"; sites: readonly SiteId[]; alternatives: readonly CountCriterion[] };
    /** Optional form field for a nominee; empty means a self-application. */
    nomineeField?: string;
    membership?: {
        groups: readonly string[];
        currentUserFallback?: string;
    };
    policyPage: string;
}

const applicationEligibilityPolicies = new Map<string, ApplicationEligibilityPolicy>([
    ["patroller", {
        policyPage: "萌娘百科:维护姬",
        count: {
            mode: "allSites",
            sites: [
                { site: "zh", namespaces: [0, 10, 14], minimum: 201 },
                { site: "commons", namespaces: [6, 14], minimum: 26 },
            ],
        },
    }],
    ["sysop", {
        policyPage: "萌娘百科:管理员",
        count: {
            mode: "allSites",
            sites: [
                { site: "zh", namespaces: [0, 10, 14], minimum: 601 },
                { site: "commons", namespaces: [6, 14], minimum: 51 },
            ],
        },
        membership: { groups: ["patroller", "honoredmaintainer"], currentUserFallback: "honoredmaintainer" },
    }],
    ["interfaceAdmin", {
        policyPage: "萌娘百科:界面管理员",
        membership: { groups: ["sysop", "techeditor"] },
    }],
    ["techEditor", {
        count: {
            mode: "anyCombined",
            sites: ["zh", "commons"],
            alternatives: [
                { namespaces: [10, 828], minimum: 201 },
                { namespaces: [828], minimum: 51 },
            ],
        },
        nomineeField: "1",
        policyPage: "萌娘百科:技术编辑员",
    }],
    ["checkuser", {
        membership: { groups: ["sysop"] },
        policyPage: "萌娘百科:用户查核员",
    }],
    ["oversight", {
        membership: { groups: ["sysop"] },
        policyPage: "萌娘百科:监督员",
    }],
    ["bureaucrat", {
        membership: { groups: ["sysop"] },
        policyPage: "萌娘百科:行政员",
    }],
]);

const APPLICATION_MEMBERSHIP_SOURCE = "MediaWiki:Data-UserGroup.json";

export { APPLICATION_MEMBERSHIP_SOURCE, applicationEligibilityPolicies, type ApplicationEligibilityPolicy, type CountCriterion };
