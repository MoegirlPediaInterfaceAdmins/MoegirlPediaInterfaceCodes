"use strict";
window.RLQ ||= [];
window.RLQ.push(async () => {
    await mw.loader.using("ext.gadget.GothicMoe");
    const controller = $("#toggleNospzGothicMoeFontFamily-controller");
    const target = $("#toggleNospzGothicMoeFontFamily-target");
    const checkbox = $("<input>");
    checkbox.attr({
        type: "checkbox",
        id: "toggleNospzGothicMoeFontFamily-checkbox",
    }).prop("checked", true).addClass("toggleNospzGothicMoeFontFamily-unselectable");
    const label = $("<label>");
    label.attr("for", "toggleNospzGothicMoeFontFamily-checkbox").text("开启字体").addClass("toggleNospzGothicMoeFontFamily-unselectable");
    checkbox.on("change", () => {
        const checked = checkbox.prop("checked");
        label.text(checked ? "开启字体" : "关闭字体");
        target[checked ? "removeClass" : "addClass"]("toggleNospzGothicMoeFontFamily-suppress");
    }).triggerHandler("change");
    controller.text(" | 点击右侧勾选框查看字体效果：").append(checkbox).append(label);
});
