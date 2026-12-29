import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startBatch } from "#packages/Cat-a-lot/src/batch.ts";
import { DEFAULT_PREFS } from "#packages/Cat-a-lot/src/prefs.ts";
import { createState } from "#packages/Cat-a-lot/src/state.ts";
import { installMw } from "./helpers/mw.ts";
import type {
    ApiClient,
    BatchHooks,
    BatchOptions,
    CatALotPrefs,
    ConfirmChoice,
    EditMode,
    EditPageParams,
    PageWikitext,
} from "#packages/Cat-a-lot/src/types.ts";

/** 构造页面 wikitext 查询结果。 */
const page = (content: string, overrides: Partial<PageWikitext> = {}): PageWikitext => ({
    content,
    revid: 42,
    curtimestamp: "2026-01-02T00:00:00Z",
    missing: false,
    invalid: false,
    ...overrides,
});

/** 假 ApiClient：只实现批处理用到的查询/编辑/中止。 */
const createFakeApi = (
    impl: (title: string) => Promise<PageWikitext>,
    variantImpl?: (catNames: readonly string[], batchSize?: number) => Promise<Map<string, string>>,
) => {
    const fetchPageWikitext = vi.fn(impl);
    const resolveCategoryVariants = vi.fn(
        variantImpl ?? ((catNames: readonly string[], batchSize?: number): Promise<Map<string, string>> => {
            void batchSize;
            return Promise.resolve(new Map(catNames.map((name) => [name, name])));
        }),
    );
    const editPage = vi.fn((params: EditPageParams): Promise<void> => {
        void params;
        return Promise.resolve();
    });
    const abortActive = vi.fn<() => void>();
    const api: ApiClient = {
        fetchCategoryTree: vi.fn(() => Promise.resolve({ missing: false, parents: [], subs: [] })),
        fetchCategorySuggestions: vi.fn(() => Promise.resolve([])),
        fetchPageWikitext,
        resolveCategoryVariants,
        editPage,
        grantFlood: vi.fn(() => Promise.resolve()),
        revokeFlood: vi.fn(() => Promise.resolve()),
        abortActive,
    };
    return { api, fetchPageWikitext, resolveCategoryVariants, editPage, abortActive };
};

/** 假 BatchHooks。 */
const createFakeHooks = () => {
    const askDialog = vi.fn((options: { message: string; showCancel: boolean }): Promise<boolean> => {
        void options;
        return Promise.resolve(true);
    });
    const askMoveAllDialog = vi.fn((options: {
        message: string;
        primaryLabel: string;
        extraLabel: string;
    }): Promise<ConfirmChoice> => {
        void options;
        return Promise.resolve("primary");
    });
    const notify = vi.fn();
    const setRunning = vi.fn((running: boolean) => {
        void running;
    });
    const setCurrentTitle = vi.fn((title: string) => {
        void title;
    });
    const setProgress = vi.fn((done: number, total: number) => {
        void done;
        void total;
    });
    const onPageDone = vi.fn((title: string) => {
        void title;
    });
    const requestSelfFlood = vi.fn((): Promise<boolean> => Promise.resolve(true));
    const releaseSelfFlood = vi.fn((): Promise<void> => Promise.resolve());
    const hooks: BatchHooks = {
        askDialog,
        askMoveAllDialog,
        notify,
        setRunning,
        setCurrentTitle,
        setProgress,
        onPageDone,
        requestSelfFlood,
        releaseSelfFlood,
    };
    return {
        hooks,
        askDialog,
        askMoveAllDialog,
        notify,
        setRunning,
        setCurrentTitle,
        setProgress,
        onPageDone,
        requestSelfFlood,
        releaseSelfFlood,
    };
};

interface SetupOptions {
    titles?: string[];
    mode?: EditMode;
    sourceCat?: string;
    targetCat?: string;
    isAllSelected?: boolean;
    hasBotRight?: boolean;
    isSysopOrStaff?: boolean;
    prefs?: CatALotPrefs;
    page?: (title: string) => Promise<PageWikitext>;
}

/** 组装一次批处理所需的全部依赖。 */
const createSetup = (options: SetupOptions = {}) => {
    const apiBundle = createFakeApi(options.page ?? (() => Promise.resolve(page("text"))));
    const hookBundle = createFakeHooks();
    const batchOptions: BatchOptions = {
        titles: options.titles ?? ["Page:1"],
        mode: options.mode ?? "add",
        sourceCat: options.sourceCat ?? "Source",
        targetCat: options.targetCat ?? "Target",
        isAllSelected: options.isAllSelected ?? false,
        prefs: options.prefs ?? { ...DEFAULT_PREFS },
        hasBotRight: options.hasBotRight ?? false,
        isSysopOrStaff: options.isSysopOrStaff ?? false,
        api: apiBundle.api,
        hooks: hookBundle.hooks,
    };
    return { ...apiBundle, ...hookBundle, options: batchOptions };
};

beforeEach(() => {
    // validateCategoryTitle 依赖 mw.Title；批次测试只需 Title 与 wgULS
    installMw();
    vi.stubGlobal("wgULS", (hans: string, hant?: string | null) => hant ?? hans);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("startBatch：前置校验", () => {
    it("空 titles：提示后返回空结果", async () => {
        const setup = createSetup({ titles: [] });
        const result = await startBatch(setup.options).result;
        expect(result).toEqual({
            total: 0,
            done: 0,
            stopped: false,
            skippedAlready: [],
            skippedNotFound: [],
            skippedVariant: [],
            skippedServer: [],
        });
        expect(setup.askDialog).toHaveBeenCalledWith(expect.objectContaining({ showCancel: false }));
        expect(setup.fetchPageWikitext).not.toHaveBeenCalled();
        expect(setup.editPage).not.toHaveBeenCalled();
    });

    it("remove 之外目标分类非法：提示后返回", async () => {
        const setup = createSetup({ titles: ["Page:1"], mode: "add", targetCat: "Bad|Target" });
        const result = await startBatch(setup.options).result;
        expect(result.total).toBe(1);
        expect(setup.askDialog).toHaveBeenCalledWith(expect.objectContaining({ showCancel: false }));
        expect(setup.fetchPageWikitext).not.toHaveBeenCalled();
    });

    it("普通用户选择超过 50 页：提示后返回", async () => {
        const titles = Array.from({ length: 51 }, (_value, index) => `Page:${index}`);
        const setup = createSetup({ titles, hasBotRight: false, isSysopOrStaff: false });
        const result = await startBatch(setup.options).result;
        expect(result.total).toBe(51);
        expect(result.done).toBe(0);
        const ask = setup.askDialog.mock.calls[0][0];
        expect(ask.message).toContain("50");
        expect(ask.showCancel).toBe(false);
        expect(setup.setRunning).not.toHaveBeenCalled();
        expect(setup.fetchPageWikitext).not.toHaveBeenCalled();
    });

    it("分类成员全部迁移（move + isAllSelected）：提示分类重定向，取消时不执行编辑", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            isAllSelected: true,
        });
        setup.askMoveAllDialog.mockResolvedValueOnce("cancel");
        const result = await startBatch(setup.options).result;
        expect(result.done).toBe(0);
        expect(setup.askMoveAllDialog).toHaveBeenCalledTimes(1);
        const ask = setup.askMoveAllDialog.mock.calls[0][0];
        expect(ask.message).toContain("{{分类重定向|Target}}");
        expect(ask.message).toContain("機器人自動處理");
        expect(ask.extraLabel).toBe("懸掛分類重定向");
        expect(ask.primaryLabel).toBe("立即執行");
        expect(setup.setRunning).not.toHaveBeenCalled();
        expect(setup.fetchPageWikitext).not.toHaveBeenCalled();
        expect(setup.editPage).not.toHaveBeenCalled();
    });

    it("分类成员全部迁移（move + isAllSelected）：选择替换为重定向时直接覆盖当前分类页", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            isAllSelected: true,
        });
        setup.askMoveAllDialog.mockResolvedValueOnce("extra");
        const result = await startBatch(setup.options).result;
        expect(result.done).toBe(0);
        expect(setup.fetchPageWikitext).toHaveBeenCalledWith("Category:Source");
        expect(setup.editPage).toHaveBeenCalledTimes(1);
        expect(setup.editPage).toHaveBeenCalledWith(expect.objectContaining({
            title: "Category:Source",
            baserevid: 42,
            text: "#重定向 [[:Category:Target]]\n{{分类重定向|Target}}",
            summary: "[[Help:Cat-a-lot|Cat-a-lot]]：分类重定向至[[Cat:Target]]",
        }));
        expect(setup.notify).toHaveBeenCalledWith(expect.stringContaining("Category:Source"), "success");
    });

    it("替换分类重定向时遇到 assertuserfailed：停批并记录失败", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            isAllSelected: true,
        });
        setup.askMoveAllDialog.mockResolvedValueOnce("extra");
        setup.editPage.mockRejectedValueOnce(Object.assign(new Error("登录已失效"), {
            error: { code: "assertuserfailed", info: "登录已失效" },
        }));

        const result = await startBatch(setup.options).result;

        expect(result.stopped).toBe(true);
        expect(result.skippedServer).toEqual(["Category:Source（登录已失效）"]);
        expect(setup.notify).toHaveBeenCalledWith(expect.any(String), "error");
        expect(setup.abortActive).toHaveBeenCalled();
    });

    it("分类成员全部迁移（move + isAllSelected）：确认执行后继续批量编辑", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            isAllSelected: true,
            page: () => Promise.resolve(page("[[Category:Source]]")),
        });
        setup.askMoveAllDialog.mockResolvedValueOnce("primary");
        const result = await startBatch(setup.options).result;
        expect(setup.askMoveAllDialog).toHaveBeenCalledTimes(1);
        expect(result.done).toBe(1);
        expect(setup.editPage).toHaveBeenCalledTimes(1);
    });

    it("非全部迁移或非 move 模式：不弹出分类重定向提示", async () => {
        const partialMove = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            isAllSelected: false,
            page: () => Promise.resolve(page("[[Category:Source]]")),
        });
        await startBatch(partialMove.options).result;
        expect(partialMove.askMoveAllDialog).not.toHaveBeenCalled();

        const fullCopy = createSetup({
            titles: ["Page:1"],
            mode: "copy",
            sourceCat: "Source",
            targetCat: "Target",
            isAllSelected: true,
            page: () => Promise.resolve(page("[[Category:Source]]")),
        });
        await startBatch(fullCopy.options).result;
        expect(fullCopy.askMoveAllDialog).not.toHaveBeenCalled();
    });
});

describe("startBatch：编辑与标签", () => {
    it("普通用户使用 Cat-a-lot 标签、bot=false，并更新 hooks 状态", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            page: () => Promise.resolve(page("text")),
        });
        const result = await startBatch(setup.options).result;
        expect(result).toEqual({
            total: 1,
            done: 1,
            stopped: false,
            skippedAlready: [],
            skippedNotFound: [],
            skippedVariant: [],
            skippedServer: [],
        });
        expect(setup.editPage).toHaveBeenCalledTimes(1);
        const payload = setup.editPage.mock.calls[0][0];
        expect(payload).toEqual(expect.objectContaining({
            title: "Page:1",
            text: "text\n[[Category:Target]]\n",
            watchlist: "preferences",
            minor: false,
            bot: false,
            tags: "Cat-a-lot",
            baserevid: 42,
            starttimestamp: "2026-01-02T00:00:00Z",
        }));
        expect(setup.onPageDone).toHaveBeenCalledWith("Page:1");
        expect(setup.setRunning.mock.calls).toEqual([[true], [false]]);
        expect(setup.setCurrentTitle).toHaveBeenCalledWith("Page:1");
        expect(setup.setCurrentTitle).toHaveBeenLastCalledWith("");
        expect(setup.setProgress.mock.calls[0]).toEqual([0, 1]);
        expect(setup.setProgress.mock.calls.at(-1)).toEqual([1, 1]);
        expect(setup.abortActive).not.toHaveBeenCalled();
        expect(setup.releaseSelfFlood).not.toHaveBeenCalled();
    });

    it("bot 用户使用 Cat-a-lot|Bot 标签并提交 bot=1", async () => {
        const setup = createSetup({ titles: ["Page:1"], hasBotRight: true });
        await startBatch(setup.options).result;
        const payload = setup.editPage.mock.calls[0][0];
        expect(payload.tags).toBe("Cat-a-lot|Bot");
        expect(payload.bot).toBe(true);
    });

    it.each<[EditMode, string, string]>([
        ["add", "text", "[[Help:Cat-a-lot|Cat-a-lot]]：加入分类[[Cat:Target]]"],
        ["copy", "text\n[[Category:Source]]", "[[Help:Cat-a-lot|Cat-a-lot]]：分类间复制：从[[Cat:Source]]到[[Cat:Target]]"],
        ["move", "text\n[[Category:Source]]", "[[Help:Cat-a-lot|Cat-a-lot]]：分类间移动：从[[Cat:Source]]到[[Cat:Target]]"],
        ["remove", "text\n[[Category:Source]]", "[[Help:Cat-a-lot|Cat-a-lot]]：从分类移除：[[Cat:Source]]"],
    ])("%s 模式：编辑摘要固定为简体，不随界面变体转换", async (mode, wikitext, expected) => {
        const setup = createSetup({
            mode,
            sourceCat: "Source",
            targetCat: "Target",
            hasBotRight: true,
            page: () => Promise.resolve(page(wikitext)),
        });
        await startBatch(setup.options).result;
        expect(setup.editPage).toHaveBeenCalledTimes(1);
        expect(setup.editPage.mock.calls[0][0].summary).toBe(expected);
    });

    it("页面时间戳缺失时仍写入版本 ID", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            page: () => Promise.resolve(page("text", { curtimestamp: undefined })),
        });
        await startBatch(setup.options).result;
        const payload = setup.editPage.mock.calls[0][0];
        expect(payload.baserevid).toBe(42);
        expect(payload).not.toHaveProperty("basetimestamp");
        expect(payload).not.toHaveProperty("starttimestamp");
    });

    it("页面版本 ID 缺失时跳过编辑", async () => {
        const setup = createSetup({ page: () => Promise.resolve(page("text", { revid: undefined })) });
        const result = await startBatch(setup.options).result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(result.skippedServer).toHaveLength(1);
    });

    it("move 保留 sortkey 并删除源分类", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            page: () => Promise.resolve(page("text\n[[Category:Source|Key]]")),
        });
        await startBatch(setup.options).result;
        expect(setup.editPage.mock.calls[0][0].text).toBe("text\n[[Category:Target|Key]]");
    });

    it("A3：移动目标与页面分类相同：不提交编辑，记为 skipped-already", async () => {
        const setup = createSetup({
            titles: ["Page:1"],
            mode: "move",
            sourceCat: "Foo",
            targetCat: "foo",
            page: () => Promise.resolve(page("[[Category:Foo]]")),
        });
        const result = await startBatch(setup.options).result;
        expect(result.skippedAlready).toEqual(["Page:1"]);
        expect(result.done).toBe(0);
        expect(setup.editPage).not.toHaveBeenCalled();
    });
});

describe("startBatch：跳过与失败", () => {
    it("按状态分别归入 skippedAlready / skippedNotFound / skippedServer", async () => {
        const already = createSetup({
            titles: ["Already"],
            mode: "add",
            targetCat: "Target",
            hasBotRight: true,
            page: () => Promise.resolve(page("[[Category:Target]]")),
        });
        const alreadyResult = await startBatch(already.options).result;
        expect(alreadyResult.skippedAlready).toEqual(["Already"]);
        expect(alreadyResult.done).toBe(0);
        expect(already.editPage).not.toHaveBeenCalled();

        const notFound = createSetup({
            titles: ["NotFound"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            hasBotRight: true,
            page: () => Promise.resolve(page("text")),
        });
        const notFoundResult = await startBatch(notFound.options).result;
        expect(notFoundResult.skippedNotFound).toEqual(["NotFound"]);
        expect(notFoundResult.done).toBe(0);
        expect(notFound.editPage).not.toHaveBeenCalled();

        const missing = createSetup({
            titles: ["Missing"],
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            hasBotRight: true,
            page: () => Promise.resolve(page("", { content: undefined, missing: true })),
        });
        const missingResult = await startBatch(missing.options).result;
        expect(missingResult.skippedServer).toHaveLength(1);
        expect(missingResult.skippedServer[0]).toContain("Missing");
        expect(missingResult.done).toBe(0);
        expect(missing.editPage).not.toHaveBeenCalled();
    });

    it("编辑响应不确定时回读并确认已提交，计为成功", async () => {
        const setup = createSetup({ titles: ["Page:1"], hasBotRight: true });
        setup.editPage.mockRejectedValue(new Error("network boom"));
        setup.fetchPageWikitext
            .mockResolvedValueOnce(page("text"))
            .mockResolvedValueOnce(page("text\n[[Category:Target]]"));
        const result = await startBatch(setup.options).result;
        expect(result.done).toBe(1);
        expect(result.skippedServer).toEqual([]);
        expect(setup.fetchPageWikitext).toHaveBeenCalledTimes(2);
        expect(setup.onPageDone).toHaveBeenCalledWith("Page:1");
    });

    it("编辑响应不确定且回读未生效时记入 skippedServer", async () => {
        const setup = createSetup({ titles: ["Page:1"], hasBotRight: true });
        setup.editPage.mockRejectedValue(new Error("network boom"));
        setup.fetchPageWikitext
            .mockResolvedValueOnce(page("text"))
            .mockResolvedValueOnce(page("text"));
        const result = await startBatch(setup.options).result;
        expect(result.done).toBe(0);
        expect(result.skippedServer).toEqual(["Page:1（network boom）"]);
    });

    it("API 业务错误不回读，直接记入 skippedServer", async () => {
        const setup = createSetup({ titles: ["Page:1"], hasBotRight: true });
        setup.editPage.mockRejectedValue(Object.assign(new Error("页面已被保护"), {
            error: { code: "protectedpage", info: "页面已被保护" },
        }));
        const result = await startBatch(setup.options).result;
        expect(result.done).toBe(0);
        expect(result.skippedServer).toEqual(["Page:1（页面已被保护）"]);
        expect(setup.fetchPageWikitext).toHaveBeenCalledTimes(1);
    });
});

describe("startBatch：自授权与停止", () => {
    it("sysop 超过 10 页：征得同意后自授权，编辑用 Bot 标签，结束后释放", async () => {
        const titles = Array.from({ length: 11 }, (_value, index) => `Page:${index}`);
        const setup = createSetup({
            titles,
            isSysopOrStaff: true,
            hasBotRight: false,
            page: () => Promise.resolve(page("text")),
        });
        setup.requestSelfFlood.mockResolvedValue(true);
        const result = await startBatch(setup.options).result;
        expect(setup.askDialog).toHaveBeenCalledWith(expect.objectContaining({ showCancel: true }));
        expect(setup.requestSelfFlood).toHaveBeenCalledTimes(1);
        expect(result.done).toBe(11);
        expect(setup.editPage).toHaveBeenCalledTimes(11);
        expect(setup.editPage.mock.calls[0][0].tags).toBe("Cat-a-lot|Bot");
        expect(setup.editPage.mock.calls[0][0].bot).toBe(true);
        expect(setup.releaseSelfFlood).toHaveBeenCalledTimes(1);
    });

    it("sysop 自授权失败：按普通用户继续，受 20 秒间隔限制", async () => {
        vi.useFakeTimers();
        const titles = Array.from({ length: 11 }, (_value, index) => `Page:${index}`);
        const setup = createSetup({
            titles,
            isSysopOrStaff: true,
            hasBotRight: false,
            page: () => Promise.resolve(page("text")),
        });
        setup.requestSelfFlood.mockResolvedValue(false);
        const run = startBatch(setup.options);
        await vi.advanceTimersByTimeAsync(0);
        expect(setup.requestSelfFlood).toHaveBeenCalledTimes(1);
        expect(setup.editPage).toHaveBeenCalledTimes(1);
        expect(setup.editPage.mock.calls[0][0].tags).toBe("Cat-a-lot");
        run.stop();
        const result = await run.result;
        expect(result.stopped).toBe(true);
        expect(result.done).toBe(1);
        expect(setup.releaseSelfFlood).not.toHaveBeenCalled();
    });

    it("Stop 立即中断页面间延迟", async () => {
        vi.useFakeTimers();
        const setup = createSetup({
            titles: ["Page:1", "Page:2"],
            hasBotRight: false,
            page: () => Promise.resolve(page("text")),
        });
        const run = startBatch(setup.options);
        await vi.advanceTimersByTimeAsync(0);
        expect(setup.fetchPageWikitext).toHaveBeenCalledTimes(1);
        expect(setup.editPage).toHaveBeenCalledTimes(1);
        run.stop();
        const result = await run.result;
        expect(result.stopped).toBe(true);
        expect(result.total).toBe(2);
        expect(result.done).toBe(1);
        expect(result.skippedServer).toEqual([]);
        expect(setup.fetchPageWikitext).toHaveBeenCalledTimes(1);
        expect(setup.abortActive).toHaveBeenCalled();
    });

    it("Stop 立即中止当前请求，不记入失败列表", async () => {
        const pending: { reject?: (reason?: unknown) => void } = {};
        const setup = createSetup({
            titles: ["Page:1"],
            hasBotRight: false,
            page: () => new Promise<PageWikitext>((_resolve, reject) => {
                pending.reject = reject;
            }),
        });
        const run = startBatch(setup.options);
        await Promise.resolve();
        run.stop();
        expect(setup.abortActive).toHaveBeenCalled();
        pending.reject?.(new Error("abort"));
        const result = await run.result;
        expect(result.stopped).toBe(true);
        expect(result.done).toBe(0);
        expect(result.skippedServer).toEqual([]);
        expect(setup.editPage).not.toHaveBeenCalled();
    });

    it("编辑返回 assertuserfailed：立即停批并保留已完成的进度", async () => {
        const setup = createSetup({
            titles: ["Page:1", "Page:2", "Page:3"],
            hasBotRight: true,
            page: () => Promise.resolve(page("text")),
        });
        const identityError = Object.assign(new Error("您的登录状态已失效"), {
            error: { code: "assertuserfailed", info: "您的登录状态已失效" },
        });
        setup.editPage
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(identityError);

        const result = await startBatch(setup.options).result;

        // 第 3 页不再发起请求
        expect(setup.fetchPageWikitext).toHaveBeenCalledTimes(2);
        expect(setup.editPage).toHaveBeenCalledTimes(2);
        expect(result.done).toBe(1);
        expect(result.stopped).toBe(true);
        expect(result.skippedServer).toEqual(["Page:2（您的登录状态已失效）"]);
        expect(setup.notify).toHaveBeenCalledWith(expect.any(String), "error");
    });
});

describe("createState：结果弹窗门控与分类规范化", () => {
    it("普通用户超 50 页未进入批处理时，关闭提示后不弹出结果对话框", async () => {
        const { mw } = installMw({ namespaceNumber: 14, title: "Test", groups: [] });
        Object.assign(mw, {
            Api: class {
                post = vi.fn();
                postWithToken = vi.fn();
            },
        });
        const state = createState((value) => value);
        state.selectedTitles = Array.from({ length: 51 }, (_value, index) => `Page:${index}`);

        const pending = state.executeBatch("add", "Target", state.activeBatchToken);
        await Promise.resolve();
        expect(state.confirmDialog.open).toBe(true);
        expect(state.confirmDialog.message).toContain("50");
        state.resolveConfirmDialog(true);
        await pending;

        expect(state.resultDialog.open).toBe(false);
        expect(state.isBusy).toBe(false);
    });

    it("loadCategoryTree 规范化分类名且首字母大小写不同仍识别为当前分类", async () => {
        const { mw } = installMw({ namespaceNumber: 14, title: "Foo_bar", groups: [] });
        Object.assign(mw, {
            Api: class {
                post = vi.fn(() => Promise.resolve({
                    query: { pages: [{ categories: [] }] },
                }));
                postWithToken = vi.fn();
            },
        });
        const state = createState((value) => value);

        await state.loadCategoryTree("foo_bar");
        expect(state.currentCategory).toBe("Foo bar");
        expect(state.canActOnCurrentCategory).toBe(false);

        await state.loadCategoryTree("other_cat");
        expect(state.currentCategory).toBe("Other cat");
        expect(state.canActOnCurrentCategory).toBe(true);
    });
});

describe("startBatch：分类变体与边界处理", () => {
    it("move/remove 能通过变体解析匹配繁简不同但同源的分类并缓存查询结果", async () => {
        const setup = createFakeApi(
            (title) => Promise.resolve(page(`Body\n[[Category:英雄聯盟競技賽事|${title}]]\n`)),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟競技賽事" ? "英雄联盟竞技赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1", "Page2"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "英雄联盟赛事",
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(result.done).toBe(2);
        expect(result.skippedNotFound).toEqual([]);
        expect(setup.editPage).toHaveBeenNthCalledWith(1, expect.objectContaining({
            title: "Page1",
            text: "Body\n[[Category:英雄联盟赛事|Page1]]\n",
        }));
        expect(setup.editPage).toHaveBeenNthCalledWith(2, expect.objectContaining({
            title: "Page2",
            text: "Body\n[[Category:英雄联盟赛事|Page2]]\n",
        }));
        // 前置校验 [sourceCat, targetCat] 1 次 + Page1 查询变体 1 次，Page2 复用缓存
        expect(setup.resolveCategoryVariants).toHaveBeenCalledTimes(2);
    });

    it("直接命中原分类时不逐页触发 converttitles；仅在未找到原分类时逐页解析（非特权单标题）", async () => {
        const directSetup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄联盟竞技赛事]]\n")),
        );
        const directHooks = createFakeHooks();
        const directRun = startBatch({
            titles: ["Page1", "Page2"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "英雄联盟赛事",
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: directSetup.api,
            hooks: directHooks.hooks,
        });
        await directRun.result;
        // 仅前置校验 [sourceCat, targetCat] 1 次，不随页面数重复查询
        expect(directSetup.resolveCategoryVariants).toHaveBeenCalledTimes(1);

        const nonPrivSetup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:电子竞技]]\n[[Category:英雄聯盟競技賽事]]\n[[Category:2018年]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟競技賽事" ? "英雄联盟竞技赛事" : name]),
            )),
        );
        const nonPrivHooks = createFakeHooks();
        const nonPrivRun = startBatch({
            titles: ["Page1"],
            mode: "remove",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "",
            prefs: DEFAULT_PREFS,
            hasBotRight: false,
            isSysopOrStaff: false,
            api: nonPrivSetup.api,
            hooks: nonPrivHooks.hooks,
        });

        const nonPrivResult = await nonPrivRun.result;
        expect(nonPrivResult.done).toBe(1);
        expect(nonPrivSetup.resolveCategoryVariants.mock.calls.every(([, size]) => size === 1)).toBe(true);
    });

    it("部分选中移动时，页面为规范拼写而目标为等价变体时绝不改写为红链", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄联盟竞技赛事]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟競技賽事" ? "英雄联盟竞技赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "英雄聯盟競技賽事",
            isAllSelected: false,
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(hooks.notify).toHaveBeenCalledTimes(1);
        expect(result.done).toBe(0);
        expect(result.skippedAlready).toEqual(["Page1"]);
    });

    it("add 模式下目标分类为变体且页面已有规范拼写时，利用前置缓存跳过不重复追加", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄联盟赛事]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟賽事" ? "英雄联盟赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "add",
            sourceCat: "",
            targetCat: "英雄聯盟賽事",
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(result.done).toBe(0);
        expect(result.skippedAlready).toEqual(["Page1"]);
    });

    it("copy 模式下目标分类为变体且页面已有规范拼写时跳过不重复追加", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄联盟赛事]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟賽事" ? "英雄联盟赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "copy",
            sourceCat: "原分类",
            targetCat: "英雄聯盟賽事",
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(result.done).toBe(0);
        expect(result.skippedAlready).toEqual(["Page1"]);
    });

    it("非特权用户部分选中等价移动时单标题预检后安全跳过且不改写页面", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄联盟竞技赛事]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟競技賽事" ? "英雄联盟竞技赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "英雄聯盟競技賽事",
            isAllSelected: false,
            prefs: DEFAULT_PREFS,
            hasBotRight: false,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(setup.resolveCategoryVariants).toHaveBeenCalledWith(["英雄联盟竞技赛事", "英雄聯盟競技賽事"], 1);
        expect(result.skippedAlready).toEqual(["Page1"]);
    });

    it("非特权用户选择超过 50 页时先拒绝批处理，不触发变体预检", async () => {
        const setup = createFakeApi(() => Promise.resolve(page("Body")));
        const hooks = createFakeHooks();
        const titles = Array.from({ length: 51 }, (_value, idx) => `Page${idx}`);
        const run = startBatch({
            titles,
            mode: "move",
            sourceCat: "原分类",
            targetCat: "目标分类",
            prefs: DEFAULT_PREFS,
            hasBotRight: false,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.resolveCategoryVariants).not.toHaveBeenCalled();
        expect(result.done).toBe(0);
    });

    it("部分选中移动时，若目标分类被解析为源分类的变体则绝不删除源分类链接", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄聯盟競技賽事]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟競技賽事" ? "英雄联盟竞技赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "英雄聯盟競技賽事",
            isAllSelected: false,
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(result.done).toBe(0);
        expect(result.skippedAlready).toEqual(["Page1"]);
    });

    it("全选移动时源分类与目标分类解析为同一分类则不弹出重定向确认、给出提示并跳过", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄聯盟競技賽事]]\n")),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "英雄聯盟競技賽事" ? "英雄联盟竞技赛事" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "英雄聯盟競技賽事",
            isAllSelected: true,
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(hooks.askMoveAllDialog).not.toHaveBeenCalled();
        expect(hooks.notify).toHaveBeenCalledTimes(1);
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(result.skippedAlready).toEqual(["Page1"]);
    });

    it("全选移动时前置变体查询失败则降级为普通确认弹窗（不提供分类重定向选项）", async () => {
        const setup = createFakeApi(
            () => Promise.resolve(page("Body\n[[Category:英雄联盟竞技赛事]]\n")),
            () => Promise.reject(new Error("preflight failed")),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "英雄联盟竞技赛事",
            targetCat: "目标分类",
            isAllSelected: true,
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(hooks.askMoveAllDialog).not.toHaveBeenCalled();
        expect(hooks.askDialog).toHaveBeenCalledTimes(1);
        expect(result.done).toBe(1);
    });

    it("页面存在多个同源变体拼写时全部一并移动/移除，且断网回读核对所有变体", async () => {
        let fetchCount = 0;
        const setup = createFakeApi(
            () => {
                fetchCount += 1;
                if (fetchCount === 1) {
                    return Promise.resolve(page("Body\n[[Category:变体一|K1]]\n[[Category:变体二|K2]]\n"));
                }
                return Promise.resolve(page("Body\n[[Category:目标分类|K1]]\n\n"));
            },
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "变体一" || name === "变体二" ? "原分类" : name]),
            )),
        );
        setup.editPage.mockRejectedValueOnce(new Error("network timeout"));
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "原分类",
            targetCat: "目标分类",
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(result.done).toBe(1);
        expect(setup.editPage).toHaveBeenCalledWith(expect.objectContaining({
            title: "Page1",
            text: "Body\n[[Category:目标分类|K1]]\n\n",
        }));
    });

    it("断网回读仍残留 sourceVariants 时不计为已提交", async () => {
        let fetchCount = 0;
        const setup = createFakeApi(
            () => {
                fetchCount += 1;
                if (fetchCount === 1) {
                    return Promise.resolve(page("Body\n[[Category:变体一|K1]]\n[[Category:变体二|K2]]\n"));
                }
                return Promise.resolve(page("Body\n[[Category:目标分类|K1]]\n[[Category:变体二|K2]]\n"));
            },
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "变体一" || name === "变体二" ? "原分类" : name]),
            )),
        );
        setup.editPage.mockRejectedValueOnce(new Error("network timeout"));
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "原分类",
            targetCat: "目标分类",
            prefs: DEFAULT_PREFS,
            hasBotRight: true,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(result.done).toBe(0);
        expect(result.skippedServer).toEqual(["Page1（network timeout）"]);
    });

    it("非特权用户单页分类超出查询预算时跳过不完整编辑并上报原因", async () => {
        const manyCats = Array.from({ length: 25 }, (_value, idx) => `[[Category:Cat${idx}]]`).join("\n");
        const setup = createFakeApi(
            () => Promise.resolve(page(`Body\n${manyCats}\n[[Category:源变体]]\n`)),
            (catNames) => Promise.resolve(new Map(
                catNames.map((name) => [name, name === "源变体" ? "源分类" : name]),
            )),
        );
        const hooks = createFakeHooks();
        const run = startBatch({
            titles: ["Page1"],
            mode: "move",
            sourceCat: "源分类",
            targetCat: "目标分类",
            prefs: DEFAULT_PREFS,
            hasBotRight: false,
            isSysopOrStaff: false,
            api: setup.api,
            hooks: hooks.hooks,
        });

        const result = await run.result;
        expect(setup.editPage).not.toHaveBeenCalled();
        expect(result.done).toBe(0);
        expect(result.skippedNotFound).toEqual([]);
        expect(result.skippedServer).toEqual([]);
        expect(result.skippedVariant).toHaveLength(1);
        expect(result.skippedVariant[0]).toContain("Page1");
        // 前置单标题校验 2 次 + 单页最多 20 次变体查询
        expect(setup.resolveCategoryVariants.mock.calls.length).toBeLessThanOrEqual(22);
    });

    it("变体查询失败时不缓存错误结果、在后续页面重试并记入 skippedVariant", async () => {
        vi.useFakeTimers();
        try {
            const events: string[] = [];
            let attempt = 0;
            const setup = createFakeApi(
                (title) => {
                    events.push(`fetch:${title}`);
                    return Promise.resolve(page("Body\n[[Category:CatA]]\n"));
                },
                (catNames) => {
                    events.push(`variant:${catNames.join(",")}`);
                    attempt += 1;
                    if (attempt === 1) {
                        return Promise.reject(new Error("variant lookup failed"));
                    }
                    return Promise.resolve(new Map(catNames.map((name) => [name, name])));
                },
            );
            const hooks = createFakeHooks();
            const run = startBatch({
                titles: ["Page1", "Page2"],
                mode: "remove",
                sourceCat: "MissingSource",
                targetCat: "",
                prefs: DEFAULT_PREFS,
                hasBotRight: false,
                isSysopOrStaff: false,
                api: setup.api,
                hooks: hooks.hooks,
            });

            await vi.runAllTimersAsync();
            const result = await run.result;
            expect(result.skippedServer).toEqual([]);
            expect(result.skippedVariant).toHaveLength(1);
            expect(result.skippedVariant[0]).toContain("Page1");
            expect(result.skippedVariant[0]).toContain("variant lookup failed");
            expect(result.skippedNotFound).toEqual(["Page2"]);
            // Page1 失败后未写入缓存，Page2 会重新查询 MissingSource 与 CatA
            expect(events).toEqual([
                "fetch:Page1",
                "variant:MissingSource",
                "fetch:Page2",
                "variant:MissingSource",
                "variant:CatA",
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("前置变体查询期间调用 state.stopBatch 可立即中止并提示", async () => {
        const { mw } = installMw({ namespaceNumber: 14, title: "英雄联盟竞技赛事", groups: ["sysop"] });
        let rejectPending!: (reason?: unknown) => void;
        const abortSpy = vi.fn(() => {
            rejectPending(new DOMException("Aborted", "AbortError"));
        });
        Object.assign(mw, {
            Api: class {
                post = vi.fn(() => {
                    const promise = new Promise((_resolve, reject) => {
                        rejectPending = reject;
                    }) as Promise<unknown> & { abort: () => void };
                    promise.abort = abortSpy;
                    return promise;
                });
                postWithToken = vi.fn();
            },
        });
        const state = createState((value) => value);
        state.selectedTitles = ["Page1"];

        const pending = state.executeBatch("move", "目标分类", state.activeBatchToken);
        state.batchPending = true;
        await Promise.resolve();
        state.stopBatch();
        await pending;

        expect(abortSpy).toHaveBeenCalledTimes(1);
        expect(state.resultDialog.open).toBe(false);
    });
});
