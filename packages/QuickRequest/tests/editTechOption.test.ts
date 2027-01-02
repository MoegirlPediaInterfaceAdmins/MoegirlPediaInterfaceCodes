import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "#packages/QuickRequest/src/config.ts";
import { WIKITEXT_REFRESH_DELAY_MS } from "#packages/QuickRequest/src/constants.ts";
import { REQUEST_TYPES } from "#packages/QuickRequest/src/registry.ts";
import type { MainDialogData, PreviewSubmission, QuickRequestConfig, QuickRequestContext } from "#packages/QuickRequest/src/types.ts";

interface FakeJQuery {
    0: object;
    append: (...items: unknown[]) => FakeJQuery;
    prepend: (...items: unknown[]) => FakeJQuery;
    css: (...args: unknown[]) => FakeJQuery;
    detach: () => FakeJQuery;
    text: (value?: string) => FakeJQuery;
}

const createFakeJQuery = (): FakeJQuery => {
    const el: FakeJQuery = {
        0: {},
        append: () => el,
        prepend: () => el,
        css: () => el,
        detach: () => el,
        text: () => el,
    };
    return el;
};

type EventHandler = (...args: unknown[]) => void;

class FakeWidget {
    public $element: FakeJQuery = createFakeJQuery();
    private disabled = false;
    private listeners = new Map<string, EventHandler[]>();

    public on(event: string, handler: EventHandler): this {
        const list = this.listeners.get(event) ?? [];
        list.push(handler);
        this.listeners.set(event, list);
        return this;
    }

    public emit(event: string, ...args: unknown[]): void {
        for (const handler of this.listeners.get(event) ?? []) {
            handler(...args);
        }
    }

    public setDisabled(disabled: boolean): this {
        this.disabled = disabled;
        return this;
    }

    public isDisabled(): boolean {
        return this.disabled;
    }
}

class FakeTextInputWidget extends FakeWidget {
    private value: string;
    public readOnly: boolean;
    public valid = true;

    public constructor(config: { value?: string; readOnly?: boolean } = {}) {
        super();
        this.value = config.value ?? "";
        this.readOnly = config.readOnly ?? false;
    }

    public getValue(): string {
        return this.value;
    }

    public setValue(value: string): this {
        if (this.value !== value) {
            this.value = value;
            this.emit("change", value);
        }
        return this;
    }

    public setReadOnly(readOnly: boolean): this {
        this.readOnly = readOnly;
        return this;
    }

    public setValidityFlag(valid: boolean): this {
        this.valid = valid;
        return this;
    }

    public focus(): this {
        return this;
    }
}

class FakeMultilineTextInputWidget extends FakeTextInputWidget {}

class FakeCheckboxInputWidget extends FakeWidget {
    private selected: boolean;

    public constructor(config: { selected?: boolean } = {}) {
        super();
        this.selected = config.selected ?? false;
    }

    public isSelected(): boolean {
        return this.selected;
    }

    public setSelected(selected: boolean): this {
        if (this.selected !== selected) {
            this.selected = selected;
            this.emit("change", selected);
        }
        return this;
    }
}

class FakeToggleButtonWidget extends FakeWidget {
    private value: boolean;
    public label: string;

    public constructor(config: { value?: boolean; label?: string } = {}) {
        super();
        this.value = config.value ?? false;
        this.label = config.label ?? "";
    }

    public getValue(): boolean {
        return this.value;
    }

    public setValue(value: boolean): this {
        if (this.value !== value) {
            this.value = value;
            this.emit("change", value);
        }
        return this;
    }

    public setLabel(label: string): this {
        this.label = label;
        return this;
    }
}

class FakeFieldLayout {
    public $element: FakeJQuery = createFakeJQuery();
    public fieldWidget: unknown;
    public config: { label?: string; align?: string; help?: string; helpInline?: boolean };
    public visible = true;
    public errors: string[] = [];

    public constructor(fieldWidget: unknown, config: { label?: string; align?: string; help?: string; helpInline?: boolean } = {}) {
        this.fieldWidget = fieldWidget;
        this.config = config;
    }

    public toggle(visible?: boolean): this {
        this.visible = visible ?? !this.visible;
        return this;
    }

    public setErrors(errors: string[]): this {
        this.errors = errors;
        return this;
    }
}

class FakeFieldsetLayout {
    public $element: FakeJQuery = createFakeJQuery();
    public items: unknown[] = [];

    public addItems(items: unknown[]): this {
        this.items.push(...items);
        return this;
    }

    public removeItems(items: unknown[]): this {
        const removeSet = new Set(items);
        this.items = this.items.filter((item) => !removeSet.has(item));
        return this;
    }
}

class FakeMessageWidget {
    public $element: FakeJQuery = createFakeJQuery();
    public visible = true;
    public label: unknown;

    public constructor(config: { label?: unknown } = {}) {
        this.label = config.label ?? "";
    }

    public toggle(visible?: boolean): this {
        this.visible = visible ?? !this.visible;
        return this;
    }

    public setLabel(label: unknown): this {
        this.label = label;
        return this;
    }
}

class FakePanelLayout {
    public $element: FakeJQuery = createFakeJQuery();
}

class FakeProgressBarWidget {
    public $element: FakeJQuery = createFakeJQuery();
}

interface FakeProcess {
    next: (step: () => void | Promise<void>) => FakeProcess;
    execute: () => Promise<void>;
}

const createFakeProcess = (): FakeProcess => {
    const steps: (() => void | Promise<void>)[] = [];
    const process: FakeProcess = {
        next: (step) => {
            steps.push(step);
            return process;
        },
        execute: async () => {
            for (const step of steps) {
                await step();
            }
        },
    };
    return process;
};

interface FakeActionSet {
    abilities: Record<string, boolean>;
    mode: string;
    submitLabel: string;
    setAbilities: (abilities: Record<string, boolean>) => void;
    setMode: (mode: string) => void;
    get: (filter?: { actions?: string }) => { setLabel: (label: string) => void }[];
}

class FakeProcessDialog {
    public static static: Record<string, unknown> = {};
    public $body: FakeJQuery = createFakeJQuery();
    public $overlay: FakeJQuery = createFakeJQuery();
    public opened = true;
    public closedWith: unknown[] = [];
    public sizeUpdates = 0;
    public actions: FakeActionSet = {
        abilities: {},
        mode: "default",
        submitLabel: "提交请求",
        setAbilities: (abilities: Record<string, boolean>): void => {
            Object.assign(this.actions.abilities, abilities);
        },
        setMode: (mode: string): void => {
            this.actions.mode = mode;
        },
        get: (filter?: { actions?: string }): { setLabel: (label: string) => void }[] => {
            if (filter?.actions === "submit") {
                return [{
                    setLabel: (label: string): void => {
                        this.actions.submitLabel = label;
                    },
                }];
            }
            return [];
        },
    };

    public initialize(): this {
        return this;
    }

    public getSetupProcess(): FakeProcess {
        this.opened = true;
        return createFakeProcess();
    }

    public getTeardownProcess(): FakeProcess {
        this.opened = false;
        return createFakeProcess();
    }

    public getActions(): FakeActionSet {
        return this.actions;
    }

    public isOpened(): boolean {
        return this.opened;
    }

    public updateSize(): void {
        this.sizeUpdates += 1;
    }

    public close(data?: unknown): void {
        this.closedWith.push(data);
    }
}

class FakeResizeObserver {
    public observed: unknown[] = [];

    public observe(target: unknown): void {
        this.observed.push(target);
    }

    public disconnect(): void {
        this.observed.length = 0;
    }
}

const installOouiStubs = (): void => {
    vi.stubGlobal("$", () => createFakeJQuery());
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("mw", {
        config: {
            get: (key: string): unknown => {
                if (key === "wgCategories") {
                    return [];
                }
                if (key === "wgAction") {
                    return "view";
                }
                return undefined;
            },
        },
        widgets: {
            TitleInputWidget: FakeTextInputWidget,
            UserInputWidget: FakeTextInputWidget,
        },
    });
    vi.stubGlobal("OO", {
        ui: {
            ProcessDialog: FakeProcessDialog,
            PanelLayout: FakePanelLayout,
            ProgressBarWidget: FakeProgressBarWidget,
            FieldsetLayout: FakeFieldsetLayout,
            FieldLayout: FakeFieldLayout,
            TextInputWidget: FakeTextInputWidget,
            MultilineTextInputWidget: FakeMultilineTextInputWidget,
            CheckboxInputWidget: FakeCheckboxInputWidget,
            ToggleButtonWidget: FakeToggleButtonWidget,
            MessageWidget: FakeMessageWidget,
        },
    });
};

const loadRealConfig = (): QuickRequestConfig => {
    const raw = readFileSync(new URL("../../../src/gadgets/QuickRequest/Gadget-QuickRequest.json", import.meta.url), "utf8");
    const parsed = parseConfig(raw);
    if (!parsed.ok) {
        throw new Error(`配置解析失败：${parsed.message}`);
    }
    return parsed.config;
};

const baseContext: QuickRequestContext = {
    pageName: "Template:Example",
    talkPage: "Template_talk:Example",
    userName: "Someone",
    userGroups: ["autoconfirmed"],
    now: new Date(2026, 9, 29),
    isRedirect: false,
};

interface TestableMainDialog {
    initialize: () => TestableMainDialog;
    getSetupProcess: (data?: MainDialogData) => FakeProcess;
    actions: FakeActionSet;
    closedWith: unknown[];
    fieldset: FakeFieldsetLayout;
    editTechInput: FakeCheckboxInputWidget | null;
    groupHint: FakeMessageWidget;
    paramFields: { param: { key: string }; widget: FakeTextInputWidget; layout: FakeFieldLayout }[];
    wikitext: { toggle: FakeToggleButtonWidget; input: FakeMultilineTextInputWidget };
    setSending: (sending: boolean) => void;
    collectSubmission: () => Promise<PreviewSubmission | null>;
}

const openMainDialog = async (options: {
    definitionId?: "edit" | "editConversiontable";
    config?: QuickRequestConfig;
    initialEditTech?: boolean;
    preset?: Record<string, string>;
} = {}): Promise<TestableMainDialog> => {
    installOouiStubs();
    vi.resetModules();
    const { MainDialog } = await import("#packages/QuickRequest/src/mainDialog.ts");
    const dialog = new MainDialog() as unknown as TestableMainDialog;
    dialog.initialize();
    const definition = REQUEST_TYPES[options.definitionId ?? "edit"];
    if (!definition) {
        throw new Error("类型未注册");
    }
    const config = options.config ?? loadRealConfig();
    const data: MainDialogData = {
        definition,
        context: baseContext,
        defaultTargetPage: "Template_talk:Example",
        title: definition.label,
        ...options.initialEditTech === undefined ? {} : { initialEditTech: options.initialEditTech },
        ...options.preset === undefined ? {} : { preset: options.preset },
        configPromise: Promise.resolve({ ok: true, config }),
        api: {} as mw.Api,
        targetBase: "",
        onPreview: vi.fn(),
    };
    await dialog.getSetupProcess(data).execute();
    return dialog;
};

const fieldByKey = (dialog: TestableMainDialog, key: string): { widget: FakeTextInputWidget; layout: FakeFieldLayout } => {
    const field = dialog.paramFields.find((entry) => entry.param.key === key);
    if (!field) {
        throw new Error(`未找到字段 ${key}`);
    }
    return field;
};

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
});

describe("MainDialog 编辑请求内的技术编辑请求（沙盒替换）选项", () => {
    it("普通编辑请求默认渲染未勾选的沙盒替换复选框（含 inline 对齐与帮助图标），切换时正确联动模板、组提示、校验、按钮与核对区", async () => {
        vi.useFakeTimers();
        const dialog = await openMainDialog();

        // 复选框位于「发至」下方，align 为 inline，带 help 且不设 helpInline
        expect(dialog.editTechInput).not.toBeNull();
        expect(dialog.editTechInput?.isSelected()).toBe(false);
        const checkboxLayout = dialog.fieldset.items[1] as FakeFieldLayout;
        expect(checkboxLayout.fieldWidget).toBe(dialog.editTechInput);
        expect(checkboxLayout.config.align).toBe("inline");
        expect(checkboxLayout.config.label).toBe("以沙盒页面替换（技术编辑请求）");
        expect(checkboxLayout.config.help).toContain("Template:编辑请求/技术");
        expect(checkboxLayout.config.helpInline).toBeUndefined();

        // 初始处于普通 edit 模式：组约束提示可见，提交/预览禁用
        expect(dialog.paramFields.map((field) => field.param.key)).toEqual(["original", "new", "reason"]);
        expect(dialog.fieldset.items).toContain(dialog.groupHint);
        expect(dialog.groupHint.visible).toBe(true);
        expect(dialog.actions.abilities).toMatchObject({ submit: false, preview: false });

        // 展开 wikitext 核对区并填写普通编辑请求内容
        dialog.wikitext.toggle.setValue(true);
        fieldByKey(dialog, "original").widget.setValue("旧内容");
        fieldByKey(dialog, "reason").widget.setValue("修正错误");
        expect(dialog.groupHint.visible).toBe(false);
        expect(dialog.actions.abilities).toMatchObject({ submit: true, preview: true });
        await vi.advanceTimersByTimeAsync(WIKITEXT_REFRESH_DELAY_MS);
        expect(dialog.wikitext.input.getValue()).toBe("{{subst:Template:编辑请求|original=旧内容|reason=修正错误}}");

        // 勾选切换为技术编辑请求：保留普通模式草稿并继承 reason，组提示移除，sandbox 必填标错、按钮禁用
        dialog.editTechInput?.setSelected(true);
        expect(dialog.paramFields.map((field) => field.param.key)).toEqual(["sandbox", "test", "reason"]);
        expect(dialog.fieldset.items).not.toContain(dialog.groupHint);
        expect(dialog.groupHint.visible).toBe(false);
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("修正错误");
        expect(fieldByKey(dialog, "sandbox").layout.errors).toEqual(["沙盒版本页面不能为空"]);
        expect(dialog.actions.abilities).toMatchObject({ submit: false, preview: false });

        // 填写 sandbox/test 并修改 reason：按钮恢复可用，核对区切换为 Template:编辑请求/技术
        fieldByKey(dialog, "sandbox").widget.setValue("Template:Example/sandbox");
        fieldByKey(dialog, "test").widget.setValue("Template:Example/testcases");
        fieldByKey(dialog, "reason").widget.setValue("按沙盒整页更新");
        expect(fieldByKey(dialog, "sandbox").layout.errors).toEqual([]);
        expect(dialog.actions.abilities).toMatchObject({ submit: true, preview: true });
        await vi.advanceTimersByTimeAsync(WIKITEXT_REFRESH_DELAY_MS);
        expect(dialog.wikitext.input.getValue()).toBe(
            "{{subst:Template:编辑请求/技术|sandbox=Template:Example/sandbox|test=Template:Example/testcases|reason=按沙盒整页更新}}",
        );

        const techSubmission = await dialog.collectSubmission();
        expect(techSubmission?.submittedText).toBe(
            "{{subst:Template:编辑请求/技术|sandbox=Template:Example/sandbox|test=Template:Example/testcases|reason=按沙盒整页更新}}",
        );

        // 取消勾选切回普通编辑请求：恢复 original 草稿，同步更新后的 reason，核对区切回 Template:编辑请求
        dialog.editTechInput?.setSelected(false);
        expect(dialog.paramFields.map((field) => field.param.key)).toEqual(["original", "new", "reason"]);
        expect(dialog.fieldset.items).toContain(dialog.groupHint);
        expect(fieldByKey(dialog, "original").widget.getValue()).toBe("旧内容");
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("按沙盒整页更新");
        expect(dialog.groupHint.visible).toBe(false);
        expect(dialog.actions.abilities).toMatchObject({ submit: true, preview: true });
        await vi.advanceTimersByTimeAsync(WIKITEXT_REFRESH_DELAY_MS);
        expect(dialog.wikitext.input.getValue()).toBe("{{subst:Template:编辑请求|original=旧内容|reason=按沙盒整页更新}}");

        // 再次勾选切回技术编辑请求：sandbox 与 test 草稿完整保留
        dialog.editTechInput?.setSelected(true);
        expect(fieldByKey(dialog, "sandbox").widget.getValue()).toBe("Template:Example/sandbox");
        expect(fieldByKey(dialog, "test").widget.getValue()).toBe("Template:Example/testcases");
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("按沙盒整页更新");

        // 两种模式均有草稿时，清空 reason 再切换回 edit：已清除的 reason 不应重新出现
        fieldByKey(dialog, "reason").widget.setValue("");
        dialog.editTechInput?.setSelected(false);
        expect(fieldByKey(dialog, "original").widget.getValue()).toBe("旧内容");
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("");
    });

    it("initialEditTech=true 预勾选并预填 preset；清空预填字段后往返切换不被旧 preset 覆写", async () => {
        const dialog = await openMainDialog({
            initialEditTech: true,
            preset: {
                sandbox: "Template:Example/sandbox",
                test: "Template:Example/testcases",
                reason: "预填修改原因",
            },
        });

        expect(dialog.editTechInput?.isSelected()).toBe(true);
        expect(fieldByKey(dialog, "sandbox").widget.getValue()).toBe("Template:Example/sandbox");
        expect(fieldByKey(dialog, "test").widget.getValue()).toBe("Template:Example/testcases");
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("预填修改原因");
        expect(dialog.actions.abilities).toMatchObject({ submit: true, preview: true });

        // 清空 sandbox 与 reason 后切去 edit 再切回：草稿中的空串优先级高于 preset
        fieldByKey(dialog, "sandbox").widget.setValue("");
        fieldByKey(dialog, "reason").widget.setValue("");
        expect(dialog.actions.abilities).toMatchObject({ submit: false, preview: false });

        dialog.editTechInput?.setSelected(false);
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("");
        expect(dialog.groupHint.visible).toBe(true);
        expect(dialog.actions.abilities).toMatchObject({ submit: false, preview: false });

        dialog.editTechInput?.setSelected(true);
        expect(fieldByKey(dialog, "sandbox").widget.getValue()).toBe("");
        expect(fieldByKey(dialog, "test").widget.getValue()).toBe("Template:Example/testcases");
        expect(fieldByKey(dialog, "reason").widget.getValue()).toBe("");
        expect(dialog.actions.abilities).toMatchObject({ submit: false, preview: false });
    });

    it("setSending 同步锁定与解锁沙盒替换复选框", async () => {
        const dialog = await openMainDialog();
        expect(dialog.editTechInput?.isDisabled()).toBe(false);

        dialog.setSending(true);
        expect(dialog.editTechInput?.isDisabled()).toBe(true);
        expect(dialog.actions.abilities).toMatchObject({ submit: false, preview: false });

        dialog.setSending(false);
        expect(dialog.editTechInput?.isDisabled()).toBe(false);
    });

    it("editConversiontable 不渲染沙盒替换复选框", async () => {
        const dialog = await openMainDialog({ definitionId: "editConversiontable" });
        expect(dialog.editTechInput).toBeNull();
        expect(dialog.paramFields.map((field) => field.param.key)).toEqual(["original1", "new1", "original2", "new2", "other", "reason"]);
    });

    it("配置缺失 editTech 时：普通 edit 静默降级不渲染复选框，initialEditTech=true 报 configError 关闭", async () => {
        const realConfig = loadRealConfig();
        const configWithoutEditTech: QuickRequestConfig = {
            types: { edit: realConfig.types.edit },
        };

        const normalDialog = await openMainDialog({ config: configWithoutEditTech });
        expect(normalDialog.closedWith).toEqual([]);
        expect(normalDialog.editTechInput).toBeNull();
        expect(normalDialog.paramFields.map((field) => field.param.key)).toEqual(["original", "new", "reason"]);
        fieldByKey(normalDialog, "new").widget.setValue("新增内容");
        const submission = await normalDialog.collectSubmission();
        expect(submission?.submittedText).toBe("{{subst:Template:编辑请求|new=新增内容}}");

        const techDialog = await openMainDialog({
            config: configWithoutEditTech,
            initialEditTech: true,
        });
        expect(techDialog.closedWith).toEqual([
            { action: "configError", message: "MediaWiki:Gadget-QuickRequest.json 缺少 editTech 类型条目" },
        ]);

        // editTech 条目存在但缺少有效 template 时同样按缺失处理
        const configWithInvalidEditTech: QuickRequestConfig = {
            types: {
                edit: realConfig.types.edit,
                editTech: { variants: realConfig.types.userGroup.variants ?? [] },
            },
        };
        const degradedDialog = await openMainDialog({ config: configWithInvalidEditTech });
        expect(degradedDialog.closedWith).toEqual([]);
        expect(degradedDialog.editTechInput).toBeNull();

        const invalidTechDialog = await openMainDialog({
            config: configWithInvalidEditTech,
            initialEditTech: true,
        });
        expect(invalidTechDialog.closedWith).toEqual([
            { action: "configError", message: "MediaWiki:Gadget-QuickRequest.json 缺少 editTech 类型条目" },
        ]);
    });
});

describe("index.ts open(\"editTech\") 兼容入口", () => {
    it("open(\"editTech\", preset) 透传 initialEditTech: true 与 preset，且在转换表页面仍打开 edit", async () => {
        const openWindow = vi.fn<(dialog: unknown, data: MainDialogData) => void>();
        const prefetchConfig = vi.fn().mockResolvedValue({ ok: true, config: loadRealConfig() });

        vi.doMock("#packages/QuickRequest/src/entries.ts", () => ({ mountEntries: vi.fn() }));
        vi.doMock("#packages/QuickRequest/src/config.ts", () => ({
            prefetchConfig,
            findTypeConfig: vi.fn(),
            isGroupSatisfied: vi.fn(() => true),
        }));
        vi.doMock("#packages/QuickRequest/src/openWindow.ts", () => ({ openWindow }));
        vi.doMock("#packages/QuickRequest/src/api.ts", () => ({
            canPreviewParse: () => false,
            getApiForSite: vi.fn(() => ({})),
            isCurrentHost: () => true,
            isZhHost: () => true,
            parseWikitext: vi.fn(),
        }));

        installOouiStubs();
        vi.stubGlobal("window", {});
        vi.stubGlobal("libGetPageNames", () => ({ talkPage: "MediaWiki_talk:Conversiontable/zh-hans" }));
        vi.stubGlobal("mw", {
            config: {
                get: (key: string): unknown => {
                    switch (key) {
                        case "wgPageName":
                            return "MediaWiki:Conversiontable/zh-hans";
                        case "wgUserName":
                            return "Someone";
                        case "wgUserGroups":
                            return ["autoconfirmed"];
                        case "wgIsRedirect":
                            return false;
                        default:
                            return undefined;
                    }
                },
            },
        });

        await import("#packages/QuickRequest/src/index.ts");

        window.libQuickRequest?.open("editTech", { sandbox: "User:Someone/sandbox" });
        expect(openWindow).toHaveBeenCalledTimes(1);
        const techData = openWindow.mock.calls[0][1];
        expect(techData.definition.id).toBe("edit");
        expect(techData.initialEditTech).toBe(true);
        expect(techData.preset).toEqual({ sandbox: "User:Someone/sandbox" });

        window.libQuickRequest?.open("edit");
        expect(openWindow).toHaveBeenCalledTimes(2);
        const convData = openWindow.mock.calls[1][1];
        expect(convData.definition.id).toBe("editConversiontable");
        expect(convData.initialEditTech).toBeUndefined();
    });
});
