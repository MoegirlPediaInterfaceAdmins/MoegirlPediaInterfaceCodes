import { DIALOG_SIZE, MAX_PREVIEW_BODY_HEIGHT } from "./constants.ts";
import { toErrorMessage } from "./errors.ts";
import { confirmAmbiguousRetry, confirmRetry, showError } from "./messageDialog.ts";
import { fetchLastSectionAnchor, sendEdit } from "./send.ts";
import type { SendParams } from "./send.ts";
import { AmbiguousSubmissionStore } from "./submissionState.ts";
import type { PreviewDialogData } from "./types.ts";

/**
 * 预览对话框：展示 action=parse 渲染出的 HTML，可折叠查看待提交正文，并执行发送。
 *
 * 发送失败时本对话框保持开启、输入原样保留，「重试」直接在同一流程内重新提交；
 * 结果未知时先提示核对讨论页历史，并在主表单会话内按提交内容保留该状态；
 * 之后每次重新发送前都要再次确认，只有明确选择「仍要重试」才重新提交。
 */
class PreviewDialog extends OO.ui.ProcessDialog {
    /** 见 MainDialog 中关于 static 必须写全的说明。 */
    static override static: OO.ui.ProcessDialog.Static = {
        ...OO.ui.ProcessDialog.static,
        name: "usermessages-preview",
        title: wgULS("预览", "預覽"),
        size: DIALOG_SIZE,
        tagName: "div",
        escapable: true,
        actions: [
            { action: "send", label: wgULS("发送提醒", "傳送提醒"), flags: ["primary", "progressive"] },
            { action: "back", label: "返回", flags: ["safe"] },
        ],
    };

    private sendParams: SendParams | null = null;
    private sending = false;
    /** 主表单会话内的结果未知记录；同一份提交重新预览时沿用。 */
    private ambiguousStore = new AmbiguousSubmissionStore();

    private htmlPanel!: OO.ui.PanelLayout;
    private contentPanel!: OO.ui.PanelLayout;
    private wikitextToggle!: OO.ui.ToggleButtonWidget;
    private wikitextInput!: OO.ui.MultilineTextInputWidget;
    private wikitextLayout!: OO.ui.FieldLayout<OO.ui.MultilineTextInputWidget>;

    /**
     * 搭出预览区与可折叠的 wikitext 区。
     * @returns 本实例
     */
    public override initialize(): this {
        super.initialize();

        this.htmlPanel = new OO.ui.PanelLayout({ padded: true, expanded: false });

        this.wikitextInput = new OO.ui.MultilineTextInputWidget({
            value: "",
            readOnly: true,
            rows: 8,
            autosize: true,
            maxRows: 16,
        });
        this.wikitextLayout = new OO.ui.FieldLayout(this.wikitextInput, {
            label: "待提交的 wikitext",
            align: "top",
        });
        this.wikitextToggle = new OO.ui.ToggleButtonWidget({ label: wgULS("显示待提交的 wikitext", "顯示待提交的 wikitext"), value: false });
        this.wikitextToggle.on("change", () => {
            const expanded = this.wikitextToggle.getValue();
            this.wikitextToggle.setLabel(expanded
                ? wgULS("隐藏待提交的 wikitext", "隱藏待提交的 wikitext")
                : wgULS("显示待提交的 wikitext", "顯示待提交的 wikitext"));
            this.wikitextLayout.toggle(expanded);
            // 折叠区展开会改变内容高度，需要重算框架尺寸
            this.updateSize();
        });

        this.contentPanel = new OO.ui.PanelLayout({ padded: false, expanded: false, scrollable: true });
        this.contentPanel.$element.append(
            this.htmlPanel.$element,
            this.wikitextToggle.$element,
            this.wikitextLayout.$element,
        );
        this.$body.append(this.contentPanel.$element);
        return this;
    }

    /**
     * 从打开数据里取出渲染结果与待提交正文。
     * @param data 打开数据
     * @returns 设置流程
     */
    public override getSetupProcess(data?: OO.ui.Dialog.SetupDataMap & Record<string, unknown>): OO.ui.Process {
        return super.getSetupProcess(data).next(() => {
            const payload = data as unknown as PreviewDialogData;
            this.htmlPanel.$element.html(payload.previewHtml);
            this.wikitextInput.setValue(payload.submittedText);
            this.wikitextToggle.setValue(false);
            this.wikitextLayout.toggle(false);
            this.sendParams = {
                targetUser: payload.targetUser,
                text: payload.submittedText,
                summary: payload.editSummary,
            };
            this.ambiguousStore = payload.ambiguousStore ?? new AmbiguousSubmissionStore();
        }, this);
    }

    /**
     * 内容已插入可见 DOM 后再触发 wikipage.content，
     * 让 <gallery>、折叠元素等依赖 JS 初始化的内容在预览里也能正常工作。
     * @param data 打开数据
     * @returns 就绪流程
     */
    public override getReadyProcess(data?: OO.ui.Dialog.SetupDataMap & Record<string, unknown>): OO.ui.Process {
        return super.getReadyProcess(data).next(() => {
            mw.hook("wikipage.content").fire(this.htmlPanel.$element);
        }, this);
    }

    /**
     * 处理底部动作：拦截 back 与 send，其余交给父类。
     * @param action 动作名
     * @returns 动作流程
     */
    public override getActionProcess(action?: string): OO.ui.Process {
        if (action === "back") {
            return new OO.ui.Process(() => {
                this.close({ action: "back" });
            }, this);
        }
        if (action !== "send") {
            return super.getActionProcess(action);
        }
        return new OO.ui.Process(
            (async () => {
                const params = this.sendParams;
                if (this.sending || !params) {
                    return;
                }
                this.setSending(true);
                try {
                    // 只有在本轮流程中刚刚对「结果未知」选过「仍要重试」，才跳过下一次发送前的重复确认。
                    let confirmedAmbiguous = false;
                    for (;;) {
                        const knownDetail = this.ambiguousStore.get(params);
                        if (knownDetail !== null && !confirmedAmbiguous) {
                            if (await confirmAmbiguousRetry(wgULS("发送结果未知", "傳送結果未知"), knownDetail) !== "retry") {
                                this.setSending(false);
                                return;
                            }
                        }
                        confirmedAmbiguous = false;
                        const result = await sendEdit(params);
                        if (result.ok) {
                            // 锚点必须在关框前回读：用户看到的是连续的「发送中…」，而不是框已关闭却在干等
                            const anchor = await fetchLastSectionAnchor(result.newrevid);
                            // 对话框即将关闭，无需恢复按钮状态
                            this.close({ action: "sent", anchor });
                            return;
                        }
                        if (result.ambiguous) {
                            this.ambiguousStore.set(params, result.detail);
                            if (await confirmAmbiguousRetry(wgULS("发送结果未知", "傳送結果未知"), result.detail) !== "retry") {
                                this.setSending(false);
                                return;
                            }
                            confirmedAmbiguous = true;
                            continue;
                        }
                        if (await confirmRetry(wgULS("发送失败", "傳送失敗"), result.detail) !== "retry") {
                            this.setSending(false);
                            return;
                        }
                    }
                } catch (error) {
                    // 步骤内绝不能抛：一旦 reject，OOUI 会显示它内置的英文错误界面
                    this.setSending(false);
                    void showError(wgULS("发送失败", "傳送失敗"), toErrorMessage(error));
                }
            }) as unknown as OO.ui.Process.Step<this>,
            this,
        );
    }

    /**
     * 内容区最大高度，超出则滚动。
     * @returns 高度（px）
     */
    public override getBodyHeight(): number {
        return Math.min(super.getBodyHeight(), MAX_PREVIEW_BODY_HEIGHT);
    }

    /**
     * 发送中禁用两个按钮并改文案，防止重复投递。
     * @param sending 是否正在发送
     */
    private setSending(sending: boolean): void {
        this.sending = sending;
        this.getActions().setAbilities({ send: !sending, back: !sending });
        this.getActions()
            .get({ actions: "send" })
            .at(0)
            ?.setLabel(sending ? wgULS("发送中…", "傳送中…") : wgULS("发送提醒", "傳送提醒"));
    }
}

export { PreviewDialog };
