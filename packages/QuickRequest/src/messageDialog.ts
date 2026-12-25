import { createMessageDialogs } from "#packages/shared/src/ooui/messageDialog.ts";
import { openWindow } from "./openWindow.ts";

/**
 * 传输层失败（发送结果未知）时的「关闭 / 仍要重试」对话框。
 * addtopic 非幂等，请求可能已经提交——重试可能重复发帖，故正文警示先行、
 * 把「关闭」设为主按钮，由用户确认后再自行决定是否重试。
 */
const { confirmAmbiguousRetry, confirmRetry, showError, showMessage } = createMessageDialogs(openWindow, "QuickRequest", () => wgULS("网络异常，请求可能已经发出：请先到目标版面确认是否已存在你的请求，再决定是否重新提交。", "網路異常，請求可能已經發出：請先到目標版面確認是否已存在你的請求，再決定是否重新提交。"));

/**
 * 提交前确认项（如方针修改提醒）的「返回修改 / 继续提交」对话框。
 * @param title 标题
 * @param message 正文
 * @returns 用户的选择
 */
const confirmContinue = async (title: string, message: string | JQuery): Promise<"continue" | "close"> => {
    const action = await showMessage({ title, message }, [
        { action: "close", label: wgULS("返回修改", "返回修改"), flags: ["safe"] },
        { action: "continue", label: wgULS("继续提交", "繼續提交"), flags: ["primary", "progressive"] },
    ]);
    return action === "continue" ? "continue" : "close";
};

/**
 * 短时间内重复提交相同标题/内容时的「返回 / 仍要提交」软确认。
 * 排布对齐 confirmAmbiguousRetry：「返回」为主按钮，默认引导不重发，用户显式选择才继续提交。
 * @param title 标题
 * @param message 正文（buildDuplicateNotice 产出）
 * @returns 用户的选择
 */
const confirmDuplicateSubmit = async (title: string, message: string): Promise<"resubmit" | "close"> => {
    const action = await showMessage({ title, message }, [
        { action: "close", label: wgULS("返回", "返回"), flags: ["safe", "primary"] },
        { action: "resubmit", label: wgULS("仍要提交", "仍要提交"), flags: ["progressive"] },
    ]);
    return action === "resubmit" ? "resubmit" : "close";
};

export { confirmAmbiguousRetry, confirmContinue, confirmDuplicateSubmit, confirmRetry, showError };
