import type { SiteId } from "./types.ts";

interface CountCriterion {
    namespaces: readonly number[];
    /** Minimum inclusive count. */
    minimum: number;
}

interface ApplicationEligibilityPolicy {
    count:
        | { mode: "allSites"; sites: readonly (CountCriterion & { site: SiteId })[] }
        | { mode: "anyCombined"; sites: readonly SiteId[]; alternatives: readonly CountCriterion[] };
    /** Below-threshold results may be advisory when policy has discretionary exceptions. */
    enforcement: "advisory" | "required";
    /** Optional form field for a nominee; empty means a self-application. */
    nomineeField?: string;
    note: { hans: string; hant: string };
}

const applicationEligibilityPolicies = new Map<string, ApplicationEligibilityPolicy>([
    ["patroller", {
        count: {
            mode: "allSites",
            sites: [
                { site: "zh", namespaces: [0, 10, 14], minimum: 201 },
                { site: "commons", namespaces: [6, 14], minimum: 26 },
            ],
        },
        enforcement: "advisory",
        note: {
            hans: "编辑数量：中文站主空间、模板及分类 >200，共享站文件及分类 >25。",
            hant: "編輯數量：中文站主空間、模板及分類 >200，共享站檔案及分類 >25。",
        },
    }],
    ["sysop", {
        count: {
            mode: "allSites",
            sites: [
                { site: "zh", namespaces: [0, 10, 14], minimum: 601 },
                { site: "commons", namespaces: [6, 14], minimum: 51 },
            ],
        },
        enforcement: "advisory",
        note: {
            hans: "编辑数量：中文站主空间、模板及分类 >600，共享站文件及分类 >50。",
            hant: "編輯數量：中文站主空間、模板及分類 >600，共享站檔案及分類 >50。",
        },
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
        enforcement: "required",
        nomineeField: "1",
        note: {
            hans: "编辑数量：两站模板及模块合计 >200，或模块合计 >50。",
            hant: "編輯數量：兩站模板及模組合計 >200，或模組合計 >50。",
        },
    }],
]);

export { applicationEligibilityPolicies, type ApplicationEligibilityPolicy, type CountCriterion };
