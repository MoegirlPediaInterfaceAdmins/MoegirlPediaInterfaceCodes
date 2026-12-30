/**
 * 默认偏好设置。用户可在个人 JS 中按需覆盖任意项，其余沿用默认值，例如：
 *     window.DisamAssistPreferences = { radius: 1000, skipRedirects: false };
 */
export const defaultPreferences = {
    // 只处理这些命名空间页面的入链（参见[[Help:命名空间]]）
    targetNamespaces: [0, 4, 10, 12, 14, 118],
    // 单次抓取的入链数，'max' 为服务端上限；超出时会自动翻页
    backlinkLimit: "max" as number | "max",
    // 单次批量加载的来源页面数（上限 50，调大可减少请求次数）
    queryTitleLimit: 1,
    // 单次获取重定向的页面数（上限 50，调大可减少请求次数）
    redirectTitleLimit: 1,
    // 上下文条中链接前后各截取的字符数
    radius: 600,
    // 上下文条的最小高度（行）
    numContextLines: 6,
    // 是否保留源代码中的换行
    preserveLineBreaks: false,
    // 待提交改动在内存中保留的数量，即撤销深度
    historySize: 5,
    // 来源页面是重定向页时跳过不处理（重定向页的内链不宜改动）
    skipRedirects: true,
    // 编辑对监视列表的影响：'watch' / 'unwatch' / 'preferences' / 'nochange'
    watch: "nochange",
};
export type Preferences = typeof defaultPreferences;
declare global {
    interface Window {
        DisamAssistPreferences?: Partial<Preferences>;
    }
}
