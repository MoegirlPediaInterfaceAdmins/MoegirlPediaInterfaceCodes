import { createMessageDialogs } from "#packages/shared/src/ooui/messageDialog.ts";
import { openWindow } from "./openWindow.ts";

/**
 * 发送结果未知时的「关闭 / 仍要重试」对话框。
 * action=edit 非幂等，请求可能已经提交——重试可能重复发出提醒；先提示核对目标讨论页历史，
 * 并把「关闭」作为主按钮，由用户确认后再自行决定是否重试。
 */
const { confirmAmbiguousRetry, confirmRetry, showError } = createMessageDialogs(openWindow, "UserMessages", () => wgULS(
    "网络异常或响应未确认，提醒可能已经发出：请先查看目标用户讨论页的历史，确认提醒未发出后再决定是否重试。",
    "網路異常或回應未確認，提醒可能已經發出：請先檢視目標使用者討論頁的歷史，確認提醒未發出後再決定是否重試。",
));

export { confirmAmbiguousRetry, confirmRetry, showError };
