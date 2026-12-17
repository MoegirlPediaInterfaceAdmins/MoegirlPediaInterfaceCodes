import { describe, expect, it } from "vitest";
import buildSection from "#scripts/postCommit/buildSection.js";

const detail = (overrides = {}) => ({
    number: 8,
    name: "Run eslint",
    text: "##[error]Unexpected sync method. (n/no-sync)",
    isFallback: false,
    isTruncated: false,
    ...overrides,
});

describe("buildSection", () => {
    it("以「### <job名> 失败」标题开头", () => {
        expect(buildSection("lint", ["- 步骤 A"], []).split("\n")[0]).toBe("### lint 失败");
    });

    it("失败步骤逐行列出", () => {
        expect(buildSection("lint", ["- 步骤 A", "- 步骤 B"], [])).toContain("失败步骤：\n\n- 步骤 A\n- 步骤 B");
    });

    it("失败步骤为空时展示兜底文案", () => {
        expect(buildSection("lint", [], [])).toContain("失败步骤：\n\n- （无法获取失败步骤）\n");
    });

    it("给出 job 链接时紧随标题展示", () => {
        expect(buildSection("lint", ["- 步骤 A"], [], "https://example.test/job/5")).toContain("### lint 失败\n\n[查看失败作业](https://example.test/job/5)\n\n失败步骤：");
    });

    it("没有错误详情时省略整个 details 块", () => {
        expect(buildSection("lint", ["- 步骤 A"], [])).not.toContain("<details>");
    });

    it("无详情时的完整输出", () => {
        expect(buildSection("lint", ["- 步骤 A"], [])).toBe("### lint 失败\n\n失败步骤：\n\n- 步骤 A\n");
    });

    it("每条详情以「步骤序号 + 名称」为小标题，正文放进四反引号代码块", () => {
        const section = buildSection("job1", ["- `#8` Run eslint"], [detail()]);

        expect(section).toBe([
            "### job1 失败",
            "",
            "失败步骤：",
            "",
            "- `#8` Run eslint",
            "",
            "<details>",
            "<summary>错误详情</summary>",
            "",
            "**`#8` Run eslint**",
            "",
            "````text",
            "##[error]Unexpected sync method. (n/no-sync)",
            "````",
            "",
            "</details>",
        ].join("\n"));
    });

    it("回退详情在小标题后注明是步骤输出", () => {
        const section = buildSection("job1", ["- `#4` Installing"], [detail({ number: 4, name: "Installing", text: "plain output", isFallback: true })]);

        expect(section).toContain("**`#4` Installing**（未识别到结构化报错，以下为该步骤输出末尾 200 行）\n\n````text\nplain output\n````");
    });

    it("正文里出现四个及以上连续反引号时，围栏比最长的反引号串还长一个", () => {
        const section = buildSection("job1", ["- `#8` Run eslint"], [detail({ text: "Unexpected ``` ```` in source" })]);

        expect(section).toContain("\n`````text\nUnexpected ``` ```` in source\n`````\n");
        expect(buildSection("job1", ["- `#8` Run eslint"], [detail({ text: "Unexpected ````` in source" })])).toContain("\n``````text\n");
    });

    it("正文为空的详情不渲染", () => {
        const section = buildSection("job1", ["- `#8` Run eslint"], [detail({ text: "" })]);

        expect(section).not.toContain("<details>");
    });
});
