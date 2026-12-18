/**
 * 构建单个失败 job 的 PR 评论段落：标题 + 可选的 job 直达链接 + 失败步骤列表 + 可选的错误详情折叠块。
 * 失败步骤为空时展示「无法获取失败步骤」兜底文案；没有任何错误详情时整个 details 块省略。
 * @param {string} jobName job 名称
 * @param {string[]} failedSteps 已格式化的失败步骤行
 * @param {{ number: number, name: string, text: string, isFallback: boolean }[]} stepDetails
 * 各失败步骤的报错详情（见 parseJobLog），顺序无关紧要，按失败步骤小标题逐条渲染
 * @param {string|null} [jobLink] 失败 job 的直达链接
 * @param {string} [result] 作业执行结果
 * @returns {string} markdown 段落
 */
export default (jobName, failedSteps, stepDetails, jobLink = null, result = "failure") => {
    if (result === "cancelled" || result === "skipped") {
        const label = result === "cancelled" ? "已取消" : "未运行";
        return `### ${jobName} ${label}\n\n${jobLink ? `[查看作业](${jobLink})\n` : ""}`;
    }
    const lines = [
        `### ${jobName} 失败`,
        "",
        ...jobLink ? [`[查看失败作业](${jobLink})`, ""] : [],
        "失败步骤：",
        "",
        ...failedSteps.length > 0 ? failedSteps : ["- （无法获取失败步骤）"],
        "",
    ];
    const blocks = stepDetails.filter(({ text }) => text.length > 0);
    if (blocks.length > 0) {
        // 围栏必须比正文里最长的连续反引号串更长，否则代码块会在日志内容处提前结束；
        // 正文不含反引号时沿用四个反引号
        const fenceFor = (text) => {
            const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
            return "`".repeat(Math.max(4, longestRun + 1));
        };
        lines.push(
            "<details>",
            "<summary>错误详情</summary>",
            "",
            ...blocks.flatMap(({ number, name, text, isFallback }) => {
                const fence = fenceFor(text);
                return [
                    `**\`#${number}\` ${name}**${isFallback ? "（未识别到结构化报错，以下为该步骤输出末尾 200 行）" : ""}`,
                    "",
                    `${fence}text`,
                    text,
                    fence,
                    "",
                ];
            }),
            "</details>",
        );
    }
    return lines.join("\n");
};
