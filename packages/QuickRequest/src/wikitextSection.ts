/** 主框与预览框共用的正文核对区。 */
interface WikitextSection {
    $element: JQuery;
    toggle: OO.ui.ToggleButtonWidget;
    input: OO.ui.MultilineTextInputWidget;
}

/**
 * 按钮单独占一行，核对区与上方表单或预览正文之间留出一档面板内边距。
 * @param onToggle 切换显隐后，由所在对话框更新内容和尺寸
 * @returns 初始收起的核对区
 */
const createWikitextSection = (onToggle: (expanded: boolean) => void): WikitextSection => {
    const input = new OO.ui.MultilineTextInputWidget({
        value: "",
        readOnly: true,
        rows: 8,
        autosize: true,
        maxRows: 16,
    });
    const layout = new OO.ui.FieldLayout(input, {
        label: wgULS("待提交的 wikitext", "待提交的 wikitext"),
        align: "top",
    });
    const showLabel = wgULS("查看待提交的 wikitext", "查看待提交的 wikitext");
    const toggle = new OO.ui.ToggleButtonWidget({ label: showLabel, value: false });
    // 初始收起时显式隐藏正文。用户切换时，按钮标签与折叠区一起更新，
    // 再通知主框或预览框，保证两个对话框的展开状态与文案一致。
    layout.toggle(false);
    toggle.on("change", () => {
        const expanded = toggle.getValue();
        toggle.setLabel(expanded ? wgULS("收起待提交的 wikitext", "收起待提交的 wikitext") : showLabel);
        layout.toggle(expanded);
        onToggle(expanded);
    });
    const $element = $("<div>").css("margin-block-start", "1.14em").append(toggle.$element, layout.$element);
    return { $element, toggle, input };
};

export { type WikitextSection, createWikitextSection };
