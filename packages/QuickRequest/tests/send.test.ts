import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_TAG } from "#packages/QuickRequest/src/constants.ts";
import { confirmAmbiguousRetry, confirmContinue, confirmDuplicateSubmit, confirmRetry, showError } from "#packages/QuickRequest/src/messageDialog.ts";
import { appendTopic, postTopic, submitRequest } from "#packages/QuickRequest/src/send.ts";
import { addSubmissionRecord, getSubmissionRecords } from "#packages/QuickRequest/src/storage.ts";
import type { SubmissionRecord } from "#packages/QuickRequest/src/types.ts";

// submitRequest 的发送编排依赖确认/提示对话框；整模块桩掉，测试无需 OOUI / openWindow 运行时
vi.mock("#packages/QuickRequest/src/messageDialog.ts", () => ({
    confirmAmbiguousRetry: vi.fn((): Promise<"retry" | "close"> => Promise.resolve("close")),
    confirmContinue: vi.fn((): Promise<"continue" | "close"> => Promise.resolve("continue")),
    confirmDuplicateSubmit: vi.fn((): Promise<"resubmit" | "close"> => Promise.resolve("close")),
    confirmRetry: vi.fn((): Promise<"retry" | "close"> => Promise.resolve("close")),
    showError: vi.fn((): Promise<void> => Promise.resolve()),
}));

// 发送编排还会读写提交记录（重复提交检测）；整模块桩掉，测试无需 LocalObjectStorage 运行时
vi.mock("#packages/QuickRequest/src/storage.ts", () => ({
    addSubmissionRecord: vi.fn(),
    getPreference: vi.fn((): string | null => null),
    getSubmissionRecords: vi.fn((): SubmissionRecord[] => []),
    setPreference: vi.fn(),
}));

describe("send.ts 的编辑标签与参数组装", () => {
    beforeEach(() => {
        vi.stubGlobal("mw", {
            config: {
                get: vi.fn((key: string) => key === "wgUserName" ? "Someone" : undefined),
            },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("postTopic 缺省携带 CHANGE_TAG，applyTag 为 false 时不传递 tags", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ discussiontoolsedit: { newrevid: 101 } });
        const api = { postWithToken } as unknown as mw.Api;

        const defaultResult = await postTopic({
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.11.29",
            wikitext: "body",
            api,
        });
        expect(defaultResult).toEqual({ ok: true, newrevid: 101 });
        expect(postWithToken).toHaveBeenNthCalledWith(1, "csrf", expect.objectContaining({
            action: "discussiontoolsedit",
            paction: "addtopic",
            watchlist: "nochange",
            page: "Example_talk",
            tags: CHANGE_TAG,
        }));

        await postTopic({
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.11.29",
            wikitext: "body",
            applyTag: false,
            api,
        });
        const secondCallParams = postWithToken.mock.calls[1][1] as Record<string, unknown>;
        expect(Object.hasOwn(secondCallParams, "tags")).toBe(false);
    });

    it("postTopic 在发帖时一并监视页面", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ discussiontoolsedit: { newrevid: 101 } });
        const api = { postWithToken } as unknown as mw.Api;
        await postTopic({ page: "Talk:Example", sectionTitle: "Request", wikitext: "body", watch: true, api });
        expect(postWithToken).toHaveBeenCalledExactlyOnceWith("csrf", expect.objectContaining({ page: "Talk:Example", watchlist: "watch" }));
    });

    it("appendTopic 缺省携带 CHANGE_TAG 与 nocreate，banAppeal 场景（allowCreate: true, applyTag: false）不带 nocreate 与 tags", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ edit: { newrevid: 202 } });
        const api = { postWithToken } as unknown as mw.Api;

        const defaultResult = await appendTopic({
            page: "萌娘百科_talk:讨论版/权限变更",
            wikitext: "body",
            api,
        });
        expect(defaultResult).toEqual({ ok: true, newrevid: 202 });
        expect(postWithToken).toHaveBeenNthCalledWith(1, "csrf", expect.objectContaining({
            action: "edit",
            title: "萌娘百科_talk:讨论版/权限变更",
            section: "new",
            sectiontitle: "",
            text: "body",
            nocreate: true,
            tags: CHANGE_TAG,
        }));
        const firstCallParams = postWithToken.mock.calls[0][1] as Record<string, unknown>;
        expect(Object.hasOwn(firstCallParams, "appendtext")).toBe(false);

        await appendTopic({
            page: "User_talk:Someone",
            wikitext: "appeal body",
            allowCreate: true,
            applyTag: false,
            api,
        });
        const secondCallParams = postWithToken.mock.calls[1][1] as Record<string, unknown>;
        expect(secondCallParams).toMatchObject({
            action: "edit",
            title: "User_talk:Someone",
            section: "new",
            sectiontitle: "",
            text: "appeal body",
            assertuser: "Someone",
            watchlist: "nochange",
        });
        expect(Object.hasOwn(secondCallParams, "appendtext")).toBe(false);
        expect(Object.hasOwn(secondCallParams, "nocreate")).toBe(false);
        expect(Object.hasOwn(secondCallParams, "tags")).toBe(false);
    });
});

describe("submitRequest 发送编排", () => {
    beforeEach(() => {
        vi.stubGlobal("mw", {
            config: {
                get: vi.fn((key: string) => key === "wgUserName" ? "Someone" : undefined),
            },
        });
        // 失败路径会经 postTopic / appendTopic 打 console.warn；静音保持测试输出干净
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        // console.warn 的 spy 须还原（不还原会一路泄漏到本文件之外的用例输出）
        vi.restoreAllMocks();
        // 工厂桩是模块级单例，清掉调用记录以免跨用例累计
        vi.mocked(confirmAmbiguousRetry).mockClear();
        vi.mocked(confirmContinue).mockClear();
        vi.mocked(confirmDuplicateSubmit).mockClear();
        vi.mocked(confirmRetry).mockClear();
        vi.mocked(showError).mockClear();
        vi.mocked(getSubmissionRecords).mockClear();
        vi.mocked(addSubmissionRecord).mockClear();
    });

    it("确认项逐条确认，任一条选「返回修改」即中止：不发起发送并恢复按钮态", async () => {
        const postWithToken = vi.fn();
        const api = { postWithToken } as unknown as mw.Api;
        vi.mocked(confirmContinue)
            .mockResolvedValueOnce("continue")
            .mockResolvedValueOnce("close");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                api,
                getWarnings: () => Promise.resolve([
                    { title: "方针修改提醒", message: "该页面属于萌娘百科方针或指引。" },
                    { title: "第二条提醒", message: "请再次确认。" },
                ]),
            },
            { setSending, onSent },
        );

        expect(confirmContinue).toHaveBeenCalledTimes(2);
        expect(postWithToken).not.toHaveBeenCalled();
        // 确认在前、查重在后：中止于确认环节时不应读取提交记录
        expect(getSubmissionRecords).not.toHaveBeenCalled();
        expect(onSent).not.toHaveBeenCalled();
        expect(setSending).toHaveBeenNthCalledWith(1, true);
        expect(setSending).toHaveBeenLastCalledWith(false);
    });

    it("重复提交检测：命中窗口内同键记录且选「返回」→ 不发起发送并恢复按钮态", async () => {
        const postWithToken = vi.fn();
        const api = { postWithToken } as unknown as mw.Api;
        // 窗口内同键记录（标题键）：记录正文与本次不同，标题相同即命中
        vi.mocked(getSubmissionRecords).mockReturnValueOnce([{
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.12.02",
            wikitext: "上次的正文",
            time: Date.now() - 1000,
        }]);
        vi.mocked(confirmDuplicateSubmit).mockResolvedValueOnce("close");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        expect(getSubmissionRecords).toHaveBeenCalledTimes(1);
        expect(confirmDuplicateSubmit).toHaveBeenCalledTimes(1);
        expect(confirmDuplicateSubmit).toHaveBeenCalledWith("重复提交", "您刚刚提交过相同标题的请求，确定要再次提交吗？");
        expect(postWithToken).not.toHaveBeenCalled();
        expect(setSending).toHaveBeenNthCalledWith(1, true);
        expect(setSending).toHaveBeenLastCalledWith(false);
        expect(onSent).not.toHaveBeenCalled();
    });

    it("重复提交检测：选「仍要提交」后照常发送，成功后照常写记录与锚点回读", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ discussiontoolsedit: { newrevid: 101 } });
        const post = vi.fn().mockResolvedValue({
            parse: {
                sections: [
                    { line: "编辑请求 - Someone - 2026.12.02", anchor: "编辑请求_-_Someone_-_2026.12.02" },
                ],
            },
        });
        const api = { postWithToken, post } as unknown as mw.Api;
        vi.mocked(getSubmissionRecords).mockReturnValueOnce([{
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.12.02",
            wikitext: "上次的正文",
            time: Date.now() - 1000,
        }]);
        vi.mocked(confirmDuplicateSubmit).mockResolvedValueOnce("resubmit");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        expect(confirmDuplicateSubmit).toHaveBeenCalledTimes(1);
        expect(postWithToken).toHaveBeenCalledTimes(1);
        expect(onSent).toHaveBeenCalledWith("编辑请求_-_Someone_-_2026.12.02");
        expect(addSubmissionRecord).toHaveBeenCalledTimes(1);
    });

    it("发送 ok 后立即写提交记录，先于锚点回读", async () => {
        // 用标记序列钉死时序：发送成功 → 写记录 → 锚点查询
        const order: string[] = [];
        const postWithToken = vi.fn().mockImplementation(() => {
            order.push("send");
            return Promise.resolve({ discussiontoolsedit: { newrevid: 101 } });
        });
        const post = vi.fn().mockImplementation(() => {
            order.push("anchor");
            return Promise.resolve({ parse: { sections: [] } });
        });
        vi.mocked(addSubmissionRecord).mockImplementationOnce(() => {
            order.push("record");
        });
        const api = { postWithToken, post } as unknown as mw.Api;
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        expect(order).toEqual(["send", "record", "anchor"]);
        // 记录含目标键（页名/章节标题/正文）与提交时刻
        expect(addSubmissionRecord).toHaveBeenCalledTimes(1);
        expect(addSubmissionRecord).toHaveBeenCalledWith(expect.objectContaining({
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.12.02",
            wikitext: "body",
            // expect.any 的签名返回 any，对象字面量属性位需窄化标注以过 no-unsafe-assignment
            time: expect.any(Number) as number,
        }));
        expect(onSent).toHaveBeenCalledTimes(1);
    });

    it("重复提交检测：append 模式按正文键命中，确认正文为「相同内容」", async () => {
        const postWithToken = vi.fn();
        const api = { postWithToken } as unknown as mw.Api;
        // append 记录无章节标题（标题由模板正文自带），键退化为正文逐字比对
        vi.mocked(getSubmissionRecords).mockReturnValueOnce([{
            page: "萌娘百科_talk:讨论版/权限变更",
            wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\nbody",
            time: Date.now() - 1000,
        }]);
        vi.mocked(confirmDuplicateSubmit).mockResolvedValueOnce("close");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "萌娘百科_talk:讨论版/权限变更",
                wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\nbody",
                postMode: "append",
                api,
            },
            { setSending, onSent },
        );

        expect(confirmDuplicateSubmit).toHaveBeenCalledTimes(1);
        expect(confirmDuplicateSubmit).toHaveBeenCalledWith("重复提交", "您刚刚提交过相同内容的请求，确定要再次提交吗？");
        expect(postWithToken).not.toHaveBeenCalled();
        expect(setSending).toHaveBeenLastCalledWith(false);
        expect(onSent).not.toHaveBeenCalled();
    });

    it("发送成功：回读新修订的锚点后经 onSent 交出，且不恢复按钮态", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ discussiontoolsedit: { newrevid: 101 } });
        const post = vi.fn().mockResolvedValue({
            parse: {
                sections: [
                    { line: "旧话题", anchor: "旧话题锚点" },
                    { line: "编辑请求 - Someone - 2026.12.02", anchor: "编辑请求_-_Someone_-_2026.12.02" },
                ],
            },
        });
        const api = { postWithToken, post } as unknown as mw.Api;
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                // addtopic 的标题在提交时刻惰性生成，日期取提交时刻
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        expect(postWithToken).toHaveBeenCalledWith("csrf", expect.objectContaining({
            action: "discussiontoolsedit",
            sectiontitle: "编辑请求 - Someone - 2026.12.02",
        }));
        // 锚点回读固定在刚保存的修订上
        expect(post).toHaveBeenCalledWith(expect.objectContaining({ action: "parse", oldid: 101 }));
        expect(onSent).toHaveBeenCalledTimes(1);
        expect(onSent).toHaveBeenCalledWith("编辑请求_-_Someone_-_2026.12.02");
        // 成功路径不恢复按钮态：调用方将在 onSent 里关框
        expect(setSending).not.toHaveBeenCalledWith(false);
    });

    it("发送失败（非 ambiguous）选「关闭」：恢复按钮态且不再重发", async () => {
        const postWithToken = vi.fn().mockRejectedValue("ratelimited");
        const api = { postWithToken } as unknown as mw.Api;
        // 选「关闭」显式钉在本用例内，不依赖文件顶部的工厂缺省
        vi.mocked(confirmRetry).mockResolvedValue("close");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        expect(confirmRetry).toHaveBeenCalledTimes(1);
        expect(confirmRetry).toHaveBeenCalledWith("发送失败", expect.any(String));
        expect(confirmAmbiguousRetry).not.toHaveBeenCalled();
        expect(postWithToken).toHaveBeenCalledTimes(1);
        expect(setSending).toHaveBeenLastCalledWith(false);
        expect(onSent).not.toHaveBeenCalled();
    });

    it("传输层失败（ambiguous）换「发送结果未知」警示，不默认引导重试", async () => {
        const postWithToken = vi.fn().mockRejectedValue("http");
        const api = { postWithToken } as unknown as mw.Api;
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(1);
        expect(confirmAmbiguousRetry).toHaveBeenCalledWith("发送结果未知", expect.any(String));
        expect(confirmRetry).not.toHaveBeenCalled();
        expect(postWithToken).toHaveBeenCalledTimes(1);
        expect(setSending).toHaveBeenLastCalledWith(false);
        // 结果未知就此收手：补写带标记的记录，下次同键提交仍会给出提示
        expect(addSubmissionRecord).toHaveBeenCalledTimes(1);
        expect(addSubmissionRecord).toHaveBeenCalledWith(expect.objectContaining({ ambiguous: true }));
    });

    it("先「结果未知」后重试遇明确失败并放弃：仍按可能已发出写入 ambiguous 记录", async () => {
        const postWithToken = vi.fn()
            .mockRejectedValueOnce("http")
            .mockRejectedValueOnce("ratelimited");
        const api = { postWithToken } as unknown as mw.Api;
        vi.mocked(confirmAmbiguousRetry).mockResolvedValueOnce("retry");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                getSectionTitle: () => "编辑请求 - Someone - 2026.12.02",
                api,
            },
            { setSending, onSent },
        );

        // 第二轮是明确失败（非 ambiguous），但第一轮可能已发出：放弃时仍要记录
        expect(confirmAmbiguousRetry).toHaveBeenCalledTimes(1);
        expect(confirmRetry).toHaveBeenCalledTimes(1);
        expect(postWithToken).toHaveBeenCalledTimes(2);
        expect(addSubmissionRecord).toHaveBeenCalledWith(expect.objectContaining({ ambiguous: true }));
        expect(onSent).not.toHaveBeenCalled();
        expect(setSending).toHaveBeenLastCalledWith(false);
    });

    it("提交记录带上目标站基址：跨站同名页不会被当作重复", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ discussiontoolsedit: { newrevid: 101 } });
        const api = { postWithToken } as unknown as mw.Api;
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "萌娘百科_talk:讨论版/页面相关",
                wikitext: "body",
                getSectionTitle: () => "请求删除页面：Example",
                api,
                // delete 在共享站发起时目标在主站：记录须带上该基址
                targetBase: "https://zh.moegirl.org.cn",
            },
            { setSending, onSent },
        );

        expect(addSubmissionRecord).toHaveBeenCalledWith(expect.objectContaining({
            page: "萌娘百科_talk:讨论版/页面相关",
            targetBase: "https://zh.moegirl.org.cn",
        }));
        expect(onSent).toHaveBeenCalledTimes(1);
    });

    it("append 模式发送失败选「重试」：同一流程内重新提交，成功后按最后一节回读锚点", async () => {
        const postWithToken = vi.fn()
            .mockRejectedValueOnce("ratelimited")
            .mockResolvedValueOnce({ edit: { newrevid: 202 } });
        const post = vi.fn().mockResolvedValue({
            parse: {
                sections: [
                    { line: "旧话题", anchor: "旧话题锚点" },
                    { line: "维护姬申请 - User:Someone", anchor: "维护姬申请_-_User:Someone" },
                ],
            },
        });
        const api = { postWithToken, post } as unknown as mw.Api;
        vi.mocked(confirmRetry).mockResolvedValueOnce("retry");
        const setSending = vi.fn();
        const onSent = vi.fn();

        await submitRequest(
            {
                page: "萌娘百科_talk:讨论版/权限变更",
                wikitext: "== 维护姬申请 - User:{{subst:REVISIONUSER}} ==\nbody",
                postMode: "append",
                api,
            },
            { setSending, onSent },
        );

        expect(confirmRetry).toHaveBeenCalledTimes(1);
        // append 分发：action=edit + section=new，重试也走同一条追加发帖
        expect(postWithToken).toHaveBeenNthCalledWith(1, "csrf", expect.objectContaining({ action: "edit", section: "new" }));
        expect(postWithToken).toHaveBeenNthCalledWith(2, "csrf", expect.objectContaining({ action: "edit", section: "new" }));
        // append 的标题由模板正文在存盘替换时生成，客户端拼不出准确文本，回读退化为最后一节
        expect(onSent).toHaveBeenCalledTimes(1);
        expect(onSent).toHaveBeenCalledWith("维护姬申请_-_User:Someone");
    });

    it("流程内异常不外抛：兜底转 showError 并恢复按钮态", async () => {
        const postWithToken = vi.fn();
        const api = { postWithToken } as unknown as mw.Api;
        const setSending = vi.fn();
        const onSent = vi.fn();

        await expect(submitRequest(
            {
                page: "Example_talk",
                wikitext: "body",
                api,
                getWarnings: () => Promise.reject(new Error("确认项拉取失败")),
            },
            { setSending, onSent },
        )).resolves.toBeUndefined();

        expect(showError).toHaveBeenCalledTimes(1);
        expect(showError).toHaveBeenCalledWith("发送失败", "确认项拉取失败");
        expect(postWithToken).not.toHaveBeenCalled();
        expect(setSending).toHaveBeenLastCalledWith(false);
        expect(onSent).not.toHaveBeenCalled();
    });
});
