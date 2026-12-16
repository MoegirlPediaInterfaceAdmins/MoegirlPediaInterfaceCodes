/**
 * 构建单个失败 job 的 PR 评论段落：标题 + 可选的 job 直达链接 + 失败步骤列表 + 可选的错误详情折叠块。
 * 失败步骤为空时展示「无法获取失败步骤」兜底文案；没有任何错误详情时整个 details 块省略。
 * @param {string} jobName job 名称
 * @param {string[]} failedSteps 已格式化的失败步骤行
 * @param {{ number: number, name: string, text: string, isFallback: boolean }[]} stepDetails
 * 各失败步骤的报错详情（见 parseJobLog），顺序无关紧要，按失败步骤小标题逐条渲染
 * @param {string|null} [jobLink] 失败 job 的直达链接
 * @returns {string} markdown 段落
 */
export default (jobName, failedSteps, stepDetails, jobLink = null) => {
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
        // 日志正文里可能含三个反引号，用四个反引号作为围栏，避免代码块提前结束
        lines.push(
            "<details>",
            "<summary>错误详情</summary>",
            "",
            ...blocks.flatMap(({ number, name, text, isFallback }) => [
                `**\`#${number}\` ${name}**${isFallback ? "（未识别到结构化报错，以下为该步骤输出末尾 200 行）" : ""}`,
                "",
                "````text",
                text,
                "````",
                "",
            ]),
            "</details>",
        );
    }
    return lines.join("\n");
};
