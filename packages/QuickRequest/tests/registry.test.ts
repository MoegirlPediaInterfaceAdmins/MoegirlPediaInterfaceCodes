import { describe, expect, it } from "vitest";
import { REQUEST_TYPES, resolveRequestType } from "#packages/QuickRequest/src/registry.ts";
import type { QuickRequestContext } from "#packages/QuickRequest/src/types.ts";

const moveDefinition = REQUEST_TYPES.move;
if (moveDefinition === undefined) {
    throw new Error("move 类型未注册");
}

const context: QuickRequestContext = {
    pageName: "Example_page",
    talkPage: "Example_talk",
    userName: "Someone",
    userGroups: [],
    now: new Date(2026, 9, 29),
    isRedirect: false,
};

describe("move 类型的移动到自身校验", () => {
    it("新标题与当前页面名相同（含下划线/空格差异）时拦截", () => {
        expect(moveDefinition.validate).toBeTypeOf("function");
        expect(moveDefinition.validate?.({ original: "Example_page", "new": "Example_page", reason: "r" }, context)).not.toBe(null);
        expect(moveDefinition.validate?.({ original: "Example_page", "new": "Example page", reason: "r" }, context)).not.toBe(null);
    });

    it("仅首字母大小写不同视为同一页面，拦截", () => {
        expect(moveDefinition.validate?.({ original: "Example_page", "new": "example_page", reason: "r" }, context)).not.toBe(null);
    });

    it("新标题不同（含换命名空间）时放行", () => {
        expect(moveDefinition.validate?.({ original: "Example_page", "new": "Example page 2", reason: "r" }, context)).toBe(null);
        expect(moveDefinition.validate?.({ original: "Example_page", "new": "Help:Example page", reason: "r" }, context)).toBe(null);
    });
});

describe("阶段 5 类型的注册记录", () => {
    it("vandalReport：可见性对齐版面编辑保护（autoconfirmed），目标为长期破坏者版面，append 追加", () => {
        const definition = REQUEST_TYPES.vandalReport;
        if (definition === undefined) {
            throw new Error("vandalReport 类型未注册");
        }
        // 版面萌娘百科_talk:长期破坏者 的编辑保护即 autoconfirmed——能手动发帖的就能用表单；
        // 提请环节无用户组限制（反破坏方针限制的是 Abuse 的认定环节，不是提请）
        expect(definition.availability({ ...context, userGroups: ["autoconfirmed"] })).toBe(true);
        expect(definition.availability({ ...context, userGroups: [] })).toBe(false);
        // 模板 doc 标注版面「目前是」——配置页 targetPage 优先，此值为回退
        expect(definition.resolveTarget(context)).toBe("萌娘百科_talk:长期破坏者");
        // 模板正文以 ==提请将[[User:…]]列入破坏者列表== 开头，标题由模板生成
        expect(definition.postMode).toBe("append");
    });

    it("checkuserRecord：自动确认用户可用（无需 checkuser 权限），目标为记录页的讨论页，append 追加", () => {
        const definition = REQUEST_TYPES.checkuserRecord;
        if (definition === undefined) {
            throw new Error("checkuserRecord 类型未注册");
        }
        expect(definition.availability({ ...context, userGroups: ["autoconfirmed"] })).toBe(true);
        expect(definition.availability({ ...context, userGroups: [] })).toBe(false);
        // 记录页自身受 patrolleredit 保护，请求发到其讨论页（真实话题核实）
        expect(definition.resolveTarget(context)).toBe("萌娘百科_talk:用户查核记录");
        expect(definition.postMode).toBe("append");
    });

    it("editTech：不再作为独立类型注册，经 resolveRequestType 映射到 edit（转换表页亦不落入 editConversiontable）", () => {
        expect(REQUEST_TYPES.editTech).toBeUndefined();

        const normal = resolveRequestType("editTech", "Template:Example");
        expect(normal).toBe(REQUEST_TYPES.edit);
        expect(normal?.availability(context)).toBe(true);
        expect(normal?.resolveTarget(context)).toBe("Example_talk");
        // 模板正文不带标题；真实用例（CSS 页讨论页）的章节标题与 edit 相同
        expect(normal?.sectionTitle?.(context)).toBe("编辑请求 - Someone - 2026.10.29");

        // 转换表页面上普通 edit 仍落到 editConversiontable，而显式 editTech 须保持映射到 edit
        expect(resolveRequestType("edit", "MediaWiki:Conversiontable/zh-hans")).toBe(REQUEST_TYPES.editConversiontable);
        expect(resolveRequestType("editTech", "MediaWiki:Conversiontable/zh-hans")).toBe(REQUEST_TYPES.edit);
    });
});

describe("banAppeal 类型的注册记录", () => {
    it("发到本人讨论页，append 追加且允许建页，并且不应用编辑标签", () => {
        const definition = REQUEST_TYPES.banAppeal;
        if (definition === undefined) {
            throw new Error("banAppeal 类型未注册");
        }
        expect(definition.availability(context)).toBe(true);
        expect(definition.resolveTarget(context)).toBe("User_talk:Someone");
        expect(definition.postMode).toBe("append");
        expect(definition.allowCreate).toBe(true);
        expect(definition.applyTag).toBe(false);
    });
});

describe("章节标题的日期补零", () => {
    it("个位数月/日经 libPrefixNumber 补零为两位", () => {
        const editDefinition = REQUEST_TYPES.edit;
        if (editDefinition === undefined) {
            throw new Error("edit 类型未注册");
        }
        expect(editDefinition.sectionTitle?.({ ...context, now: new Date(2026, 0, 5) })).toBe("编辑请求 - Someone - 2026.01.05");
        expect(REQUEST_TYPES.move?.sectionTitle?.({ ...context, now: new Date(2026, 10, 1) })).toBe("移动请求 - Someone - 2026.11.01");
    });
});
