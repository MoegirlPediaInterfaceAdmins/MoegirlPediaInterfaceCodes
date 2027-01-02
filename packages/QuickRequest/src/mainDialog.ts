import { canPreviewParse, isZhHost, parseWikitext } from "./api.ts";
import { applicationEligibilityPolicies } from "./applicationEligibilityPolicies.ts";
import { findTypeConfig, isGroupSatisfied } from "./config.ts";
import { CONFIG_PAGE, DIALOG_SIZE, MAX_MAIN_BODY_HEIGHT, WIKITEXT_REFRESH_DELAY_MS } from "./constants.ts";
import { toErrorMessage } from "./errors.ts";
import { createParamField, readValues, validateFields } from "./fields.ts";
import type { ParamField } from "./fields.ts";
import { submitRequest } from "./send.ts";
import { buildSubmitText, buildTemplateWikitext } from "./wikitext.ts";
import { createWikitextSection } from "./wikitextSection.ts";
import type { WikitextSection } from "./wikitextSection.ts";
import { showError } from "./messageDialog.ts";
import { setPreference } from "./storage.ts";
import { resolveUIText } from "./uitext.ts";
import type {
    ConfigResult,
    MainDialogData,
    PreviewDialogData,
    PreviewSubmission,
    QuickRequestContext,
    RequestParam,
    RequestTypeDefinition,
    TemplateSpec,
    TypeConfig,
    TypeVariant,
    Warning,
} from "./types.ts";

/** 当前生效的表单规格：参数与组约束（配置模板类型与程序化类型共用）。 */
type ActiveSpec = Pick<TemplateSpec, "parameters"> & Pick<TypeConfig, "requireAnyOf">;
/** 配置模板类型的生效规格（含模板调用拼装所需字段）；程序化类型无此形态。 */
type TemplateActiveSpec = ActiveSpec & TemplateSpec;
/** 编辑请求对话框的两种模板模式（普通编辑请求 / 以沙盒页面替换的技术编辑请求）。 */
type EditMode = "edit" | "editTech";

/** 与 OOUI 默认字号下相邻字段的 12px 间距一致。 */
const FIELD_SPACING = "0.857em";

/**
 * 从类型配置提取模板规格；配置缺失或未声明有效 template 时返回 null。
 * @param typeConfig 类型配置
 * @returns 模板规格或 null
 */
const toTemplateSpec = (typeConfig: TypeConfig | null | undefined): TemplateActiveSpec | null => {
    const template = typeConfig?.template;
    if (!typeConfig || !template) {
        return null;
    }
    return {
        template,
        ...typeConfig.parameters === undefined ? {} : { parameters: typeConfig.parameters },
        ...typeConfig.requireAnyOf === undefined ? {} : { requireAnyOf: typeConfig.requireAnyOf },
        ...typeConfig.fixedParams === undefined ? {} : { fixedParams: typeConfig.fixedParams },
    };
};

/**
 * 主对话框：按请求类型展示参数表单，提交请求直发。
 * 「预览」按钮仅自动确认用户可见（渲染预览须经 action=parse）；所有用户都可展开
 * 「查看待提交的 wikitext」折叠区核对待提交正文。
 *
 * 类型配置（站内 JSON 页）在打开时才可用，因此 initialize 只搭出「加载中 / 表单」
 * 两个容器，真正的表单在 getSetupProcess 里等预取落定后再构建。
 */
class MainDialog extends OO.ui.ProcessDialog {
    /**
     * 必须逐项写全：OO.inheritClass 用 Object.create 继承静态成员，
     * { ...OO.ui.ProcessDialog.static } 展开结果是空对象。
     */
    static override static: OO.ui.ProcessDialog.Static = {
        ...OO.ui.ProcessDialog.static,
        name: "quickrequest-main",
        title: wgULS("快速申请", "快速申請"),
        size: DIALOG_SIZE,
        tagName: "div",
        escapable: true,
        actions: [
            // ActionSet#setMode 会把未列出当前模式的动作全部隐藏（未声明 modes 的动作同样被隐藏），
            // 提交与取消因此须列全两态；「预览」仅在 parse 态（自动确认用户）出现
            { action: "submit", label: wgULS("提交请求", "提交請求"), flags: ["primary", "progressive"], modes: ["parse", "default"] },
            { action: "preview", label: wgULS("预览", "預覽"), flags: ["progressive"], modes: ["parse"] },
            // 没有 action 名：OO.ui.Dialog 会自动关闭对话框
            { label: wgULS("取消", "取消"), flags: ["safe"], modes: ["parse", "default"] },
        ],
    };

    private definition!: RequestTypeDefinition;
    private context!: QuickRequestContext;
    private defaultTargetPage!: string;
    private onPreview: ((data: PreviewDialogData) => void) | undefined;
    /** 入口预填值（封禁申诉的封禁信息等）；无预填的类型为 undefined */
    private preset: Record<string, string> | undefined;
    /** 是否初始勾选「以沙盒页面替换（技术编辑请求）」（兼容 open("editTech")） */
    private initialEditTech = false;
    /** 预览解析与发帖所用 API 与目标站基址（delete 在共享站发起时指向主站） */
    private api!: mw.Api;
    private targetBase = "";
    private typeConfig: TypeConfig | null = null;
    /** 当前生效的表单规格（参数与组约束） */
    private activeSpec: ActiveSpec | null = null;
    /** 配置模板类型的模板规格；程序化类型（delete）为 null */
    private templateSpec: TemplateActiveSpec | null = null;
    private variantInput: OO.ui.DropdownInputWidget | null = null;
    /** 编辑请求对话框中普通编辑请求与技术编辑请求（沙盒替换）的模板规格、复选框及模式草稿 */
    private editSpec: TemplateActiveSpec | null = null;
    private editTechSpec: TemplateActiveSpec | null = null;
    private editTechInput: OO.ui.CheckboxInputWidget | null = null;
    private editMode: EditMode = "edit";
    private editDrafts: Partial<Record<EditMode, Record<string, string>>> = {};
    private paramFields: ParamField[] = [];
    /** 隐藏字段（hidden 参数）的固定值，键 → 值；随参数区重建 */
    private hiddenValues: Record<string, string> = {};
    /** 提交前确认项的会话级缓存，避免开框横幅与提交确认重复发查询 */
    private warningsPromise: Promise<Warning[]> | null = null;
    /** 提交中标志：Esc 关框与按钮态据此收紧，防止重复投递 */
    private watchInput: OO.ui.CheckboxInputWidget | null = null;
    private sending = false;
    /** 核对区填写的代次：表单在异步拼装期间再次变更时，旧结果据此作废 */
    private wikitextGeneration = 0;
    /** 核对区延迟重拼的计时器：连续输入期间只重拼一次 */
    private wikitextRefreshTimer: ReturnType<typeof setTimeout> | null = null;

    private loadingPanel!: OO.ui.PanelLayout;
    private formPanel!: OO.ui.PanelLayout;
    private formObserver!: ResizeObserver;
    private fieldset!: OO.ui.FieldsetLayout;
    private paramLayouts: OO.ui.Element[] = [];
    private groupHint!: OO.ui.MessageWidget;
    private wikitext!: WikitextSection;

    /**
     * 搭出「加载中」与「表单」两个容器，不碰配置（此时类型条目还未知）。
     * @returns 本实例
     */
    public override initialize(): this {
        super.initialize();

        this.loadingPanel = new OO.ui.PanelLayout({ padded: true, expanded: false });
        this.loadingPanel.$element.append(
            new OO.ui.ProgressBarWidget({ progress: false }).$element,
            $("<p>").text(wgULS("正在加载…", "正在載入…")),
        );

        this.formPanel = new OO.ui.PanelLayout({ padded: true, expanded: false, scrollable: true });
        // getBodyHeight 只限制窗口正文的高度。保持 expanded: false，让面板随内容自然伸缩，
        // 即使正文已经滚动，校验提示、动态字段和核对区的高度变化也能触发重算。
        // 程序化类型异步填入核对区后才确定内容高度，统一在布局完成后测量，关框后不再重算。
        this.formObserver = new ResizeObserver(() => {
            if (this.isOpened()) {
                this.updateSize();
            }
        });
        this.formObserver.observe(this.formPanel.$element[0]);

        // 待提交正文的折叠核对区：所有用户可用，展开时现拼、收起不占位；
        // 控件在此一次建好，buildForm 时挂到表单尾部（参数区随变体重建，折叠区不动）
        this.wikitext = createWikitextSection((expanded) => {
            if (expanded) {
                void this.fillWikitext();
            } else {
                // 收起即作废在途重拼：排队的定时器不该再触发，在途的异步构建也不该再写隐藏的核对区
                this.cancelWikitextRefresh();
            }
        });

        this.$body.append(this.loadingPanel.$element, this.formPanel.$element);
        return this;
    }

    /**
     * 等配置预取落定后把加载态换成表单。
     * 放在 setup 阶段是为了让随后的 updateSize() 按真实表单测量高度。
     * @param data 打开数据
     * @returns 设置流程
     */
    public override getSetupProcess(data?: OO.ui.Dialog.SetupDataMap & Record<string, unknown>): OO.ui.Process {
        return super.getSetupProcess(data).next(
            (async () => {
                const { definition, context, defaultTargetPage, configPromise, onPreview, preset, offerWatch, initialEditTech, api, targetBase } = data as unknown as MainDialogData;
                this.definition = definition;
                this.context = context;
                this.defaultTargetPage = defaultTargetPage;
                this.onPreview = onPreview;
                this.preset = preset;
                this.initialEditTech = initialEditTech === true;
                this.editSpec = null;
                this.editTechSpec = null;
                this.editTechInput = null;
                this.watchInput = offerWatch ? new OO.ui.CheckboxInputWidget({ selected: false }) : null;
                this.editMode = "edit";
                this.editDrafts = {};
                this.api = api;
                this.targetBase = targetBase;
                this.getActions().setAbilities({ submit: false, preview: false });

                // 程序化表单类型（delete）不经配置页：字段（含动态下拉选项与权限显隐）现取现建
                const programmatic = definition.programmaticForm;
                if (programmatic) {
                    try {
                        const parameters = await programmatic.buildParams(context);
                        this.buildForm({ parameters, ...programmatic.requireAnyOf === undefined ? {} : { requireAnyOf: programmatic.requireAnyOf } }, null);
                    } catch (error) {
                        this.close({ action: "formError", message: toErrorMessage(error) });
                        return;
                    }
                    this.loadingPanel.$element.detach();
                    return;
                }

                // 以下为配置页类型。index 的约定：非程序化类型必带 configPromise；
                // 缺失说明调用方违约，按表单构建失败呈现（同时完成类型收窄）
                if (!configPromise) {
                    this.close({ action: "formError", message: wgULS("缺少配置预取", "缺少組態預取") });
                    return;
                }
                // configPromise 承诺不 reject，catch 只是兜底；步骤内绝不能抛，
                // 一旦 reject，OOUI 会显示它内置的英文错误界面
                const result = await configPromise.catch((error: unknown): ConfigResult => ({ ok: false, message: toErrorMessage(error) }));
                if (!result.ok) {
                    this.close({ action: "configError", message: result.message });
                    return;
                }

                const typeConfig = findTypeConfig(result.config, definition.id);
                if (!typeConfig) {
                    this.close({ action: "configError", message: wgULS(`${CONFIG_PAGE} 缺少 ${definition.id} 类型条目`, `${CONFIG_PAGE} 缺少 ${definition.id} 類型條目`) });
                    return;
                }

                // 编辑请求支持在框内勾选切换为技术编辑请求（Template:编辑请求/技术）；
                // 仅当由 open("editTech") 显式打开且配置缺失有效 editTech 时报 configError，
                // 普通 open("edit") 在缺失 editTech 配置时静默降级、不渲染该复选框。
                let editTechSpec: TemplateActiveSpec | null = null;
                if (definition.id === "edit") {
                    editTechSpec = toTemplateSpec(findTypeConfig(result.config, "editTech"));
                    if (this.initialEditTech && !editTechSpec) {
                        this.close({ action: "configError", message: wgULS(`${CONFIG_PAGE} 缺少 editTech 类型条目`, `${CONFIG_PAGE} 缺少 editTech 類型條目`) });
                        return;
                    }
                }

                // 表单构建失败与配置无关，单独归因，免得被报成「配置页读取失败」
                try {
                    this.buildForm(null, typeConfig, editTechSpec);
                } catch (error) {
                    this.close({ action: "formError", message: toErrorMessage(error) });
                    return;
                }
                this.loadingPanel.$element.detach();
            }) as unknown as OO.ui.Process.Step<this>,
            this,
        )
            .next(() => {
                // 预览按钮按解析能力显隐（modes 机制）：自动确认用户可发起 action=parse，落在
                // parse 态；其余用户落在 default 态，「预览」按钮隐藏、直发不受影响。
                // 表单构建失败的关闭路径也会走到这一步——setMode 只调整动作显隐，无副作用
                this.getActions().setMode(canPreviewParse(this.context.userGroups) ? "parse" : "default");
            }, this);
    }

    /**
     * 处理底部动作：拦截 submit 与 preview，其余（取消等）交给父类。
     * 不手动 pushPending：OOUI 的 executeAction 已在整个流程（含其中的 await）外挂了一层
     * pending，鼠标点击被 onActionClick 的 isPending 守卫拦下；但 Ctrl+Enter 是 OOUI 的
     * 主动作快捷键、直接 executeAction 不经该守卫——故两个分支入口都先同步认领 sending
     * 作重入锁，任一流程在途时其余动作（含重复的自身）不再进入。
     * @param action 动作名
     * @returns 动作流程
     */
    public override getActionProcess(action?: string): OO.ui.Process {
        if (action === "submit") {
            return new OO.ui.Process(
                (async () => {
                    if (this.sending) {
                        return;
                    }
                    // 只置标志不动按钮态：可视的「正在提交…」留给 submitRequest 的 setSending
                    // 钩子接管（幂等）；此处认领只堵 collectSubmission 窗口内的 Ctrl+Enter 重入，
                    // 并行进入会让双发帖各自绕过对方的重复确认
                    this.sending = true;
                    try {
                        const submission = await this.collectSubmission();
                        if (!this.isOpened() || !submission) {
                            this.setSending(false);
                            return;
                        }
                        // 发送编排（确认项逐条确认 → 重复确认 → 发帖循环 → 锚点回读）在 send.ts 的 submitRequest，
                        // 与预览框提交共用；onSent 只做关框收尾——它运行在 submitRequest 的通用
                        // try/catch 内，跳转必须交给关闭之后的 index 收尾，不可在此处做
                        await submitRequest(
                            {
                                page: submission.targetPage,
                                wikitext: submission.submittedText,
                                ...submission.getSectionTitle === undefined ? {} : { getSectionTitle: submission.getSectionTitle },
                                ...submission.postMode === undefined ? {} : { postMode: submission.postMode },
                                ...submission.allowCreate === undefined ? {} : { allowCreate: submission.allowCreate },
                                watch: submission.watch === true,
                                ...submission.applyTag === undefined ? {} : { applyTag: submission.applyTag },
                                ...submission.eligibilityCheck === undefined ? {} : { eligibilityCheck: submission.eligibilityCheck },
                                api: this.api,
                                targetBase: this.targetBase,
                                ...this.definition.warnings === undefined
                                    ? {}
                                    : { getWarnings: (): Promise<Warning[]> => this.loadWarnings() },
                            },
                            {
                                setSending: (sending: boolean) => {
                                    this.setSending(sending);
                                },
                                onSent: (anchor: string) => {
                                    this.close({ action: "sent", page: submission.targetPage, anchor });
                                },
                            },
                        );
                    } catch (error) {
                        // 步骤内绝不能抛：一旦 reject，OOUI 会显示内置的英文错误界面，
                        // 且 sending 不会复位——表单锁死、Esc 也关不掉
                        this.setSending(false);
                        void showError(wgULS("提交失败", "提交失敗"), toErrorMessage(error));
                    }
                }) as unknown as OO.ui.Process.Step<this>,
                this,
            );
        }
        if (action !== "preview") {
            return super.getActionProcess(action);
        }
        return new OO.ui.Process(
            (async () => {
                // 同款重入锁：预览解析在途时按 Ctrl+Enter 不应触发直发提交，反向同理
                if (this.sending) {
                    return;
                }
                this.sending = true;
                try {
                    const submission = await this.collectSubmission();
                    if (!this.isOpened() || !submission) {
                        this.setSending(false);
                        return;
                    }

                    // 「预览」按钮仅自动确认用户可见（setup 时按 canPreviewParse 定 modes），
                    // 此处不再有降级形态：解析失败提示后留在主框，用户可继续直发
                    let previewHtml: string;
                    try {
                        // title 传发帖目标页：{{ARTICLEPAGENAME}} 等页面上下文相关魔法字
                        // 必须按目标页解析，预览才与真实保存结果一致；API 也按目标站取
                        // （delete 在共享站发起时经 ForeignApi 到主站解析）
                        previewHtml = await parseWikitext(submission.submittedText, submission.targetPage, this.api);
                    } catch (error) {
                        // 失败细节只留控制台，提示不展开技术缘由
                        console.warn("[QuickRequest] 预览渲染失败", error);
                        void showError(wgULS("预览失败", "預覽失敗"), wgULS("暂时无法生成预览，可直接提交请求。", "暫時無法產生預覽，可直接提交請求。"));
                        this.setSending(false);
                        return;
                    }
                    if (!this.isOpened()) {
                        this.setSending(false);
                        return;
                    }

                    const data: PreviewDialogData = {
                        title: wgULS(`预览：${this.definition.label}`, `預覽：${this.definition.label}`),
                        previewHtml,
                        submittedText: submission.submittedText,
                        targetPage: submission.targetPage,
                        ...submission.getSectionTitle === undefined ? {} : { getSectionTitle: submission.getSectionTitle },
                        ...submission.postMode === undefined ? {} : { postMode: submission.postMode },
                        // allowCreate 同样由 collectSubmission 产出（banAppeal 建页），漏传会让
                        // append 退回 nocreate、新用户讨论页建页失败
                        ...submission.allowCreate === undefined ? {} : { allowCreate: submission.allowCreate },
                        watch: submission.watch === true,
                        ...submission.applyTag === undefined ? {} : { applyTag: submission.applyTag },
                        ...submission.eligibilityCheck === undefined ? {} : { eligibilityCheck: submission.eligibilityCheck },
                        api: this.api,
                        targetBase: this.targetBase,
                        ...this.definition.warnings === undefined
                            ? {}
                            : { getWarnings: (): Promise<Warning[]> => this.loadWarnings() },
                    };
                    // 预览数据已产出即视为本流程完成，交还提交入口（预览框叠加其上，主框待命）
                    this.setSending(false);
                    this.onPreview?.(data);
                } catch (error) {
                    // 步骤内绝不能抛：一旦 reject，OOUI 会显示内置的英文错误界面，
                    // 且 sending 不会复位——表单锁死、Esc 也关不掉
                    this.setSending(false);
                    void showError(wgULS("预览失败", "預覽失敗"), toErrorMessage(error));
                }
            }) as unknown as OO.ui.Process.Step<this>,
            this,
        );
    }

    /**
     * 关闭后不再监听表单尺寸变化。
     * @param data 关闭数据
     * @returns 清理流程
     */
    public override getTeardownProcess(data?: unknown): OO.ui.Process {
        this.formObserver.disconnect();
        return super.getTeardownProcess(data);
    }

    /**
     * 内容区最大高度，超出则滚动。
     * @returns 高度（px）
     */
    public override getBodyHeight(): number {
        return Math.min(super.getBodyHeight(), MAX_MAIN_BODY_HEIGHT);
    }

    /**
     * 提交中禁止按 Esc 关闭主框，防止请求仍在发出时误关窗口导致重复提交。
     * @returns Esc 触发的动作名；提交中返回 null
     */
    public override getEscapeAction(): string | null {
        return this.sending ? null : super.getEscapeAction();
    }

    /**
     * 构建表单。仅在类型内容就绪后调用一次（配置类型在预取落定后，程序化类型在 buildParams 落定后）。
     * 变体类型（userGroup）额外渲染「申请类型」下拉，参数区随选中变体整体重建；
     * 编辑请求（edit，且配置含有效 editTech）额外渲染沙盒替换复选框；
     * 程序化类型（delete）无变体与模板，programmaticSpec 即初始规格。
     * @param programmaticSpec 程序化表单的规格；配置页类型传 null
     * @param typeConfig 类型配置；程序化类型传 null
     * @param editTechSpec 编辑请求的可选技术编辑请求规格；非 edit 或配置缺失时为 null
     */
    private buildForm(programmaticSpec: ActiveSpec | null, typeConfig: TypeConfig | null, editTechSpec: TemplateActiveSpec | null = null): void {
        this.typeConfig = typeConfig;
        // 顶栏已展示请求名称。固定字段和动态参数放在同一组，沿用 OOUI 的字段间距。
        this.fieldset = new OO.ui.FieldsetLayout();

        const targetPage = this.resolveTargetPage();
        const displayTarget = targetPage.replace(/_/g, " ");
        const targetValue = this.targetBase === "" ? displayTarget : `${displayTarget}（${wgULS("主站", "主站")}）`;
        this.fieldset.addItems([
            // 只读输入框而非纯文本：与表单内其他控件视觉一致，长页面名横向滚动不撑破布局，且可选中复制
            new OO.ui.FieldLayout(new OO.ui.TextInputWidget({ value: targetValue, readOnly: true }), {
                label: wgULS("发至", "發至"),
                align: "top",
            }),
        ]);

        if (this.watchInput && this.targetBase === "" && targetPage === this.context.talkPage) {
            this.fieldset.addItems([new OO.ui.FieldLayout(this.watchInput, { label: wgULS("提交时监视本页", "提交時監視本頁"), align: "inline" })]);
        }

        const variants = typeConfig?.variants ?? [];
        let initialSpec: ActiveSpec | TemplateActiveSpec;
        if (variants.length > 0) {
            this.variantInput = new OO.ui.DropdownInputWidget({
                options: variants.map(({ id, label }) => ({ data: id, label: resolveUIText(label) })),
                value: variants[0]?.id,
                $overlay: this.$overlay,
            });
            this.variantInput.on("change", () => {
                this.rebuildParamArea(this.currentVariant());
            });
            this.fieldset.addItems([new OO.ui.FieldLayout(this.variantInput, { label: wgULS("申请类型", "申請類型"), align: "top" })]);
            initialSpec = variants[0];
        } else if (programmaticSpec) {
            initialSpec = programmaticSpec;
        } else {
            // 校验保证 template 与 variants 至少一项存在，此处判断同时完成类型收窄
            const baseSpec = toTemplateSpec(typeConfig);
            if (!baseSpec) {
                throw new Error(wgULS("类型配置既无模板也无变体", "類型組態既無模板也無變體"));
            }
            if (this.definition.id === "edit" && editTechSpec !== null) {
                this.editSpec = baseSpec;
                this.editTechSpec = editTechSpec;
                this.editMode = this.initialEditTech ? "editTech" : "edit";
                this.editTechInput = new OO.ui.CheckboxInputWidget({ selected: this.initialEditTech });
                this.editTechInput.on("change", () => {
                    this.switchEditMode(this.editTechInput?.isSelected() === true ? "editTech" : "edit");
                });
                this.fieldset.addItems([
                    new OO.ui.FieldLayout(this.editTechInput, {
                        label: wgULS("以沙盒页面替换（技术编辑请求）", "以沙盒頁面替換（技術編輯請求）"),
                        align: "inline",
                        help: wgULS(
                            "已在沙盒完成整页修改时勾选此项，改为填写沙盒页面与测试用例（使用 Template:编辑请求/技术）。",
                            "已在沙盒完成整頁修改時勾選此項，改為填寫沙盒頁面與測試用例（使用 Template:编辑请求/技术）。",
                        ),
                    }),
                ]);
                initialSpec = this.editMode === "editTech" ? editTechSpec : baseSpec;
            } else {
                initialSpec = baseSpec;
            }
        }

        // 组约束不指向单个控件，以整组提示呈现（文案随变体重建）。构造方式与方针警告横幅
        // 一致：无 inline 的块级形态。不在这里挂载——插入位置取决于组约束字段在参数区里的
        // 排布，由 rebuildParamArea 把它嵌到组字段紧后
        this.groupHint = new OO.ui.MessageWidget({ type: "warning" });
        // MessageWidget 没有 FieldLayout 的上间距，后一字段已自带上间距。
        this.groupHint.$element.css("margin-block-start", FIELD_SPACING);

        // 折叠核对区挂在表单尾部：随参数区一同滚动，收起时不占位
        this.formPanel.$element.append(this.fieldset.$element, this.wikitext.$element);
        this.rebuildParamArea(initialSpec);

        // 确认项（方针修改提醒等）在表单出现时即以横幅告知，不等到提交才拦；
        // 提交前的逐条确认仍保留（send.ts 的 submitRequest，主框直发与预览框提交共用）。
        // 横幅只展示正文，标题（如「提醒」）信息量低不重复；
        // 逆序 prepend 以保持与 warnings 数组一致的展示顺序
        void this.loadWarnings()
            .then((warnings) => {
                if (warnings.length === 0) {
                    return;
                }
                for (const warning of [...warnings].reverse()) {
                    const banner = new OO.ui.MessageWidget({ type: "warning", label: warning.message });
                    this.formPanel.$element.prepend(banner.$element.css("margin-block-end", FIELD_SPACING));
                }
            })
            .catch((error: unknown) => {
                console.warn("[QuickRequest] 加载提交前提醒失败", error);
            });
    }

    /** 按对话会话缓存确认项，避免开框横幅与预览提交重复请求。 */
    private loadWarnings(): Promise<Warning[]> {
        this.warningsPromise ??= this.definition.warnings?.(this.context) ?? Promise.resolve([]);
        return this.warningsPromise;
    }

    /**
     * 当前选中的变体。仅变体类型调用（variantInput 已存在）。
     * @returns 选中的变体；下拉值异常时回退首个
     */
    private currentVariant(): TypeVariant {
        const variants = this.typeConfig?.variants ?? [];
        return variants.find((variant) => variant.id === this.variantInput?.getValue()) ?? variants[0];
    }

    /**
     * 发帖目标页：配置页的 targetPage 优先（vandalReport 的版面在其模板 doc 标注
     * 「目前是」，须可配置），缺省使用入口已解析的默认目标。
     * @returns 目标页名
     */
    private resolveTargetPage(): string {
        return this.typeConfig?.targetPage ?? this.defaultTargetPage;
    }

    /**
     * 在普通编辑请求与技术编辑请求（以沙盒页面替换）之间切换。
     * 先缓存离开模式的表单值，还原目标模式既有草稿，并将公共字段 reason（修改原因）
     * 从离开模式同步到目标模式（含清空操作，避免双模式均有草稿时旧原因重新出现）。
     * @param nextMode 目标模式
     */
    private switchEditMode(nextMode: EditMode): void {
        if (nextMode === this.editMode) {
            return;
        }
        const targetSpec = nextMode === "editTech" ? this.editTechSpec : this.editSpec;
        if (!targetSpec) {
            return;
        }
        const currentValues = this.collectValues();
        this.editDrafts[this.editMode] = currentValues;
        const existingNextDraft = this.editDrafts[nextMode];
        const nextDraft: Record<string, string> = existingNextDraft ? { ...existingNextDraft } : {};
        const hasReason = this.activeSpec?.parameters?.some((param) => param.key === "reason") ?? false;
        if (hasReason) {
            nextDraft.reason = currentValues.reason;
        }
        this.editMode = nextMode;
        this.rebuildParamArea(targetSpec, nextDraft);
    }

    /**
     * 按模板规格重建参数区与组约束提示。初次构建、变体切换与编辑请求模式切换共用；
     * 切换变体时不传 draft（各变体字段结构不同），切换编辑请求模式时传入 draft 保留草稿。
     * @param spec 生效的表单规格
     * @param draft 切换模式时需还原的草稿（优先级高于 preset / auto / default）
     */
    private rebuildParamArea(spec: ActiveSpec, draft?: Record<string, string>): void {
        this.activeSpec = spec;
        // 配置模板类型才有模板规格；程序化类型（delete）的正文不经 buildTemplateWikitext
        this.templateSpec = Reflect.has(spec, "template") ? spec as TemplateActiveSpec : null;
        // 只移除上个变体/模式的参数与提示，保留「发至」、「申请类型」和沙盒替换复选框。
        this.fieldset.removeItems(this.paramLayouts);
        // 初始值优先级：切换模式保留的草稿（含用户显式清空的空串）＞ 入口预填（preset）＞
        // auto: currentPage（本页名，取代旧的 preloadparams[]/$1 预填）＞ 配置 default
        const initialValue = (param: RequestParam): string | undefined => {
            const draftValue = draft?.[param.key];
            const presetValue = this.preset?.[param.key];
            const autoValue = param.auto === "currentPage" ? this.context.pageName : undefined;
            return draftValue ?? presetValue ?? autoValue ?? param.default;
        };
        // 隐藏字段（hidden）不渲染控件，值固定为初始值、随提交一并带出
        // （move 的 original——对齐原生移动表单不显示源页面名）
        this.hiddenValues = Object.fromEntries((spec.parameters ?? [])
            .filter((param) => param.hidden === true)
            .map((param) => [param.key, initialValue(param) ?? ""] as const));
        this.paramFields = (spec.parameters ?? []).filter((param) => param.hidden !== true).map((param) => {
            const initial = initialValue(param);
            const effective = initial === undefined ? param : { ...param, "default": initial };
            return createParamField(
                effective,
                this.$overlay,
                () => {
                    this.persistPreferences();
                    this.onFormChanged();
                },
                () => {
                    this.onEnterKey();
                },
            );
        });
        // 组提示嵌在组约束字段最后一个的紧后方：提示只关于这几个字段，若落在参数区末尾，
        // delete 的批量提删、回车提交等开关字段会夹在字段与提示之间，看起来错位；
        // 无组约束的规格不插入（groupHint 不入 DOM，toggle 无视觉效果）
        const groupKeys = spec.requireAnyOf ?? [];
        let hintIndex = -1;
        this.paramFields.forEach(({ param }, index) => {
            if (groupKeys.includes(param.key)) {
                hintIndex = index + 1;
            }
        });
        this.paramLayouts = this.paramFields.map(({ layout }) => layout);
        if (hintIndex !== -1) {
            this.paramLayouts.splice(hintIndex, 0, this.groupHint);
        }
        this.fieldset.addItems(this.paramLayouts);

        const groupLabels = groupKeys
            .map((key) => {
                const label = spec.parameters?.find((param) => param.key === key)?.label;
                return label === undefined ? key : resolveUIText(label);
            });
        this.groupHint.toggle(groupLabels.length > 0);
        this.groupHint.setLabel(groupLabels.length > 0 ? wgULS(`「${groupLabels.join("」「")}」至少填写一项`, `「${groupLabels.join("」「")}」至少填寫一項`) : "");
        this.onFormChanged();
    }

    /** 当前表单全量值：隐藏字段的固定值 + 可见控件的当前值。 */
    private collectValues(): Record<string, string> {
        return { ...this.hiddenValues, ...readValues(this.paramFields) };
    }

    /** 按 visibleIf 刷新字段可见性；隐藏字段不参与校验，值仍随表单传出。 */
    private applyFieldVisibility(): void {
        const values = this.collectValues();
        for (const field of this.paramFields) {
            const rule = field.param.visibleIf;
            if (rule) {
                const nextHidden = values[rule.param] !== rule.equals;
                if (nextHidden !== field.hidden) {
                    field.hidden = nextHidden;
                    field.layout.toggle(!nextHidden);
                }
            }
        }
    }

    /**
     * 把带 storageKey 的字段当前值写入持久存储（QuickRequest 键）。
     * 只在值变化回调里调用——表单初始化不触发 change 事件，旧键回退值不会被误写进新键。
     */
    private persistPreferences(): void {
        for (const { param, read } of this.paramFields) {
            if (param.storageKey !== undefined) {
                setPreference(param.storageKey, read());
            }
        }
    }

    /** enterSubmits 字段的回车回调：表单有效、非提交中且任一 storageKey 偏好开启时，回车直达「提交请求」。 */
    private onEnterKey(): void {
        if (!this.activeSpec || this.isPending()) {
            return;
        }
        const enabled = this.paramFields.some(({ param, read }) => param.storageKey !== undefined && read() === "1");
        if (!enabled) {
            return;
        }
        if (validateFields(this.paramFields) !== null || !isGroupSatisfied(this.activeSpec, this.collectValues())) {
            return;
        }
        void this.executeAction("submit");
    }

    /** 重算「提交请求」与「预览」的可用性，并刷新可见性、字段级校验提示与组约束提示。 */
    private onFormChanged(): void {
        if (!this.activeSpec) {
            return;
        }
        this.applyFieldVisibility();
        const firstInvalid = validateFields(this.paramFields);
        const groupSatisfied = isGroupSatisfied(this.activeSpec, this.collectValues());
        this.groupHint.toggle(!groupSatisfied);
        // 两个入口共用同一判定：预览同样要收集并校验表单，表单无效时它和直发一样点不动
        const submittable = firstInvalid === null && groupSatisfied;
        this.getActions().setAbilities({ submit: submittable, preview: submittable });
        // 核对区已展开就随表单重拼：它存在的意义是「所见即所发」，
        // 内容停在展开那一刻就等于让用户按旧正文做最后确认
        if (this.wikitext.toggle.getValue()) {
            this.scheduleWikitextRefresh();
        }
    }

    /**
     * 安排核对区重拼（防抖）。程序化表单（delete）的正文构建要查批量清单的重定向，
     * 逐键重拼会把网络查询放大成风暴，故统一延后一拍：连续输入只在停顿时拼一次。
     */
    private scheduleWikitextRefresh(): void {
        if (this.wikitextRefreshTimer !== null) {
            clearTimeout(this.wikitextRefreshTimer);
        }
        this.wikitextRefreshTimer = setTimeout(() => {
            this.wikitextRefreshTimer = null;
            // 框已关就不再填：迟到的重拼没有意义
            if (this.isOpened()) {
                void this.fillWikitext();
            }
        }, WIKITEXT_REFRESH_DELAY_MS);
    }

    /** 取消排队中的核对区重拼，并作废在途的异步填写（收起核对区时调用）。 */
    private cancelWikitextRefresh(): void {
        if (this.wikitextRefreshTimer !== null) {
            clearTimeout(this.wikitextRefreshTimer);
            this.wikitextRefreshTimer = null;
        }
        this.wikitextGeneration++;
    }

    /**
     * 现拼待提交正文填入折叠区。展开时现拼、表单变更与再次展开都按当前表单重拼；
     * 模板类型同步拼装（与 collectSubmission 同一路径，所见即所发），程序化类型
     * （delete）异步构建正文，构建失败（批量清单解析报错等）把错误文案写进框内——
     * 展开核对的意义正在于提交前当场发现它。
     * @returns 填入完成时兑现
     */
    private async fillWikitext(): Promise<void> {
        const generation = ++this.wikitextGeneration;
        const programmatic = this.definition.programmaticForm;
        let text: string;
        if (programmatic) {
            try {
                text = await programmatic.buildBody(this.collectValues(), this.context);
            } catch (error) {
                text = toErrorMessage(error);
            }
        } else {
            if (!this.templateSpec) {
                return;
            }
            text = buildSubmitText(buildTemplateWikitext(this.templateSpec, this.collectValues()));
        }
        // 等待期间表单又变过：本次结果已过期，丢弃——否则旧正文会覆盖新一轮填写的更新正文
        if (generation !== this.wikitextGeneration) {
            return;
        }
        this.wikitext.input.setValue(text);
    }

    /**
     * 提交中禁用提交与预览按钮并改文案，防止重复投递；同时锁定表单控件。
     * 锁定是必须的：本次发出的正文已在进入发送前快照，期间继续编辑不会进入请求，
     * 界面却会显示成「已改」，收尾时用户看到的表单与实际发出的内容便分叉了。
     * 变体下拉单独锁：它不在 paramFields 里，切换会重建整个参数区。
     * 「取消」没有 action 名、不经 setAbilities，但提交中的动作点击已被
     * executeAction 的 pending 状态整体拦下，无需单独处理。
     * @param sending 是否正在提交
     */
    private setSending(sending: boolean): void {
        this.sending = sending;
        if (sending) {
            this.getActions().setAbilities({ submit: false, preview: false });
        } else {
            // 不能无条件置 true：collectSubmission 校验失败也会走到这里，
            // 那样会让无效表单的「提交请求」变成可点的死路
            this.restoreActionAbilities();
        }
        this.getActions()
            .get({ actions: "submit" })
            .at(0)
            ?.setLabel(sending ? wgULS("正在提交…", "正在提交…") : wgULS("提交请求", "提交請求"));
        for (const { widget } of this.paramFields) {
            widget.setDisabled(sending);
        }
        this.variantInput?.setDisabled(sending);
        this.editTechInput?.setDisabled(sending);
        this.watchInput?.setDisabled(sending);
        this.wikitext.toggle.setDisabled(sending);
    }

    /** 按当前表单有效性恢复「提交请求」与「预览」的可用性（提交中解除后调用）。 */
    private restoreActionAbilities(): void {
        const submittable = this.activeSpec !== null
            && validateFields(this.paramFields) === null
            && isGroupSatisfied(this.activeSpec, this.collectValues());
        this.getActions().setAbilities({ submit: submittable, preview: submittable });
    }

    /**
     * 汇总当前表单，产出待预览/提交的内容。校验不过时返回 null 并给出提示。
     * 程序化表单（delete）的正文由 buildBody 异步构建，批量清单的解析校验以抛错表达、在此捕获呈现。
     * @returns 待预览/提交的内容
     */
    private async collectSubmission(): Promise<PreviewSubmission | null> {
        const spec = this.activeSpec;
        if (!spec) {
            return null;
        }
        const firstInvalid = validateFields(this.paramFields);
        if (firstInvalid) {
            firstInvalid.focus?.();
            return null;
        }
        const values = this.collectValues();
        if (!isGroupSatisfied(spec, values)) {
            void showError(wgULS("内容不完整", "內容不完整"), wgULS("请至少填写组内的一项内容。", "請至少填寫組內的一項內容。"));
            return null;
        }
        // 类型级校验（跨字段组合，如移动到自身）：返回文案即拦下
        const validationError = this.definition.validate?.(values, this.context) ?? null;
        if (validationError !== null) {
            void showError(wgULS("无法发起请求", "無法發起請求"), validationError);
            return null;
        }

        const variant = this.definition.id === "userGroup" && this.variantInput ? this.currentVariant().id : null;
        const policy = variant === null ? undefined : applicationEligibilityPolicies.get(variant);
        const nominee = policy?.nomineeField === undefined ? "" : (values[policy.nomineeField] || "").trim();
        const eligibilityCheck = variant !== null && policy !== undefined
            ? {
                variant,
                applicant: nominee || this.context.userName,
                currentUserGroups: !nominee && isZhHost() ? this.context.userGroups : [],
            }
            : undefined;

        const programmatic = this.definition.programmaticForm;
        let submittedText: string;
        if (programmatic) {
            try {
                submittedText = await programmatic.buildBody(values, this.context);
            } catch (error) {
                void showError(wgULS("内容不完整", "內容不完整"), toErrorMessage(error));
                return null;
            }
        } else {
            if (!this.templateSpec) {
                return null;
            }
            const raw = buildTemplateWikitext(this.templateSpec, values);
            // 判空基线：用户参数全空的输出（固定参数仍在）——而不是裸模板调用
            if (raw === buildTemplateWikitext(this.templateSpec, {})) {
                void showError(wgULS("内容为空", "內容為空"), wgULS("待发送的内容不能为空。", "待傳送的內容不能為空。"));
                return null;
            }
            submittedText = buildSubmitText(raw);
        }

        const targetPage = this.resolveTargetPage();

        const sectionTitle = this.definition.sectionTitle;
        // 章节标题惰性生成：日期取提交时刻，预览停留跨午夜也不会带前一天的日期发出；
        // append 模式（标题由模板正文自带）不提供；程序化类型按表单值区分（单页/批量）
        const getSectionTitle = programmatic !== undefined
            ? (): string => programmatic.buildSectionTitle(values, { ...this.context, now: new Date() })
            : sectionTitle !== undefined
                ? (): string => sectionTitle({ ...this.context, now: new Date() })
                : undefined;
        return {
            targetPage,
            submittedText,
            ...eligibilityCheck === undefined ? {} : { eligibilityCheck },
            ...getSectionTitle === undefined ? {} : { getSectionTitle },
            ...this.definition.postMode === undefined ? {} : { postMode: this.definition.postMode },
            ...this.definition.allowCreate === undefined ? {} : { allowCreate: this.definition.allowCreate },
            watch: this.watchInput?.isSelected() === true,
            ...this.definition.applyTag === undefined ? {} : { applyTag: this.definition.applyTag },
        };
    }
}

export { MainDialog };
