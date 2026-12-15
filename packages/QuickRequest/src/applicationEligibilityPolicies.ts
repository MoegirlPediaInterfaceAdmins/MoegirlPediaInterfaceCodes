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
    /** Below-threshold results may be advisory when policy has discretionary exceptions. */
    enforcement: "advisory" | "required";
    /** Optional form field for a nominee; empty means a self-application. */
    nomineeField?: string;
    membership?: {
        groups: readonly string[];
        currentUserFallback?: string;
    };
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
        membership: { groups: ["patroller", "honoredmaintainer"], currentUserFallback: "honoredmaintainer" },
        note: {
            hans: "一般须为正式维护姬或荣誉维护人员。维护姬任职满 30 日、近 30 日无不活跃警告与恢复权限等例外须人工核对。编辑数量：中文站主空间、模板及分类 >600，共享站文件及分类 >50。",
            hant: "一般須為正式維護姬或榮譽維護人員。維護姬任職滿 30 日、近 30 日無不活躍警告與恢復權限等例外須人工核對。編輯數量：中文站主空間、模板及分類 >600，共享站檔案及分類 >50。",
        },
    }],
    ["interfaceAdmin", {
        enforcement: "advisory",
        membership: { groups: ["sysop", "techeditor"] },
        note: {
            hans: "长期界面管理员仅限管理员或技术编辑员。技术编辑员任职满 30 日、账号注册满 365 日及近 365 日无规定的封禁记录等条件须人工核对。",
            hant: "長期介面管理員僅限管理員或技術編輯員。技術編輯員任職滿 30 日、帳號註冊滿 365 日及近 365 日無規定的封禁記錄等條件須人工核對。",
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

const APPLICATION_MEMBERSHIP_SOURCE = "Module:UserGroup/data";

export { APPLICATION_MEMBERSHIP_SOURCE, applicationEligibilityPolicies, type ApplicationEligibilityPolicy, type CountCriterion };
