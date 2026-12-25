import { createSendErrorFormatter } from "#packages/shared/src/mediawiki/errors.ts";

const describeSendError = createSendErrorFormatter({
    permissiondenied: wgULS("权限不足，无法编辑该讨论页。", "權限不足，無法編輯該討論頁。"),
    spamdetected: wgULS("内容被滥用过滤器判定为垃圾信息，已被拒绝。", "內容被濫用過濾器判定為垃圾資訊，已被拒絕。"),
}, "被濫用過濾器阻止");

export { describeSendError };
export { type ApiRejectPayload, toErrorMessage } from "#packages/shared/src/mediawiki/errors.ts";
