import { ASSERT_USER_FAILED_MESSAGE, createSendErrorFormatter } from "#packages/shared/src/mediawiki/errors.ts";

const describeSendError = createSendErrorFormatter({
    assertuserfailed: ASSERT_USER_FAILED_MESSAGE,
    permissiondenied: wgULS("权限不足，无法编辑该页面。", "權限不足，無法編輯該頁面。"),
    spamdetected: wgULS("内容被滥用过滤器判定为垃圾信息，已被拒绝。", "內容被防濫用過濾器判定為垃圾資訊，已被拒絕。"),
    missingtitle: wgULS("目标页面不存在，无法编辑。", "目標頁面不存在，無法編輯。"),
    protectedpage: wgULS("目标页面已受保护，您当前无权编辑。", "目標頁面已受保護，您目前無權編輯。"),
    cascadeprotected: wgULS("目标页面受级联保护，您当前无权编辑。", "目標頁面受連鎖保護，您目前無權編輯。"),
    titleblacklist: wgULS("目标页面标题被标题黑名单阻止。", "目標頁面標題被標題黑名單阻止。"),
}, "被防濫用過濾器阻止");

export { describeSendError };
export { type ApiRejectPayload, extractInfo, toErrorMessage } from "#packages/shared/src/mediawiki/errors.ts";
