import { openWindow } from "./openWindow.ts";

/** 消息对话框的内容。 */
interface MessageSpec {
    title: string;
    /** 纯文本或 jQuery 节点 */
    message: string | JQuery;
}

/**
 * 打开一个消息对话框并等待关闭。
 * @param spec 消息内容
 * @param actions 底部动作
 * @returns 关闭时按下的动作名；按 Esc 关闭（无数据）统一归一化为 'close'
 */
const showMessage = (spec: MessageSpec, actions: OO.ui.ActionWidget.ConfigOptions[]): Promise<string> => new Promise((resolve) => {
    const data = { title: spec.title, message: spec.message, actions };
    openWindow(new OO.ui.MessageDialog(), data, (result) => {
        resolve(result?.action ?? "close");
    });
});

/**
 * 只带「关闭」按钮的错误提示，调用方无需等待。
 * @param title 标题
 * @param message 正文
 * @returns 提示流程结束后兑现
 */
const showError = async (title: string, message: string): Promise<void> => {
    try {
        await showMessage({ title, message }, [{ action: "close", label: wgULS("关闭", "關閉"), flags: ["safe"] }]);
    } catch (error) {
        // openWindow 仍可能同步抛错（如 OOUI 未就绪），兜住以免留下未处理的 rejection
        console.error("[UserMessages] 错误提示无法显示", error);
    }
};

/**
 * 发送失败时的「关闭 / 重试」对话框。
 * @param title 标题
 * @param message 正文
 * @returns 用户的选择
 */
const confirmRetry = async (title: string, message: string): Promise<"retry" | "close"> => {
    const action = await showMessage({ title, message }, [
        { action: "close", label: wgULS("关闭", "關閉"), flags: ["safe"] },
        { action: "retry", label: wgULS("重试", "重試"), flags: ["primary", "progressive"] },
    ]);
    return action === "retry" ? "retry" : "close";
};

/**
 * 发送结果未知时的「关闭 / 仍要重试」对话框。
 * action=edit 非幂等，请求可能已经提交——重试可能重复发出提醒；先提示核对目标讨论页历史，
 * 并把「关闭」作为主按钮，由用户确认后再自行决定是否重试。
 * @param title 标题
 * @param message 正文
 * @returns 用户的选择
 */
const confirmAmbiguousRetry = async (title: string, message: string): Promise<"retry" | "close"> => {
    const action = await showMessage({
        title,
        message: `${message}${wgULS(
            "网络异常或响应未确认，提醒可能已经发出：请先查看目标用户讨论页的历史，确认提醒未发出后再决定是否重试。",
            "網路異常或回應未確認，提醒可能已經發出：請先檢視目標使用者討論頁的歷史，確認提醒未發出後再決定是否重試。",
        )}`,
    }, [
        { action: "close", label: wgULS("关闭", "關閉"), flags: ["safe", "primary"] },
        { action: "retry", label: wgULS("仍要重试", "仍要重試") },
    ]);
    return action === "retry" ? "retry" : "close";
};

export { confirmAmbiguousRetry, confirmRetry, showError };
