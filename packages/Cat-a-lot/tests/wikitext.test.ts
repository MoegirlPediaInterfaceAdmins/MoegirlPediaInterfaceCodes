import { beforeEach, describe, expect, it } from "vitest";
import {
    buildCategoryRegex,
    computeNewWikitext,
    extractCategoryNames,
    normalizeCatName,
    sameCategory,
    validateCategoryTitle,
    verifyCommittedOnServer,
} from "#packages/Cat-a-lot/src/wikitext.ts";
import { installMw } from "./helpers/mw.ts";

beforeEach(() => {
    installMw();
});

describe("normalizeCatName", () => {
    it("去首尾空白、下划线转空格并去掉命名空间前缀", () => {
        expect(normalizeCatName(" Category:Foo ")).toBe("Foo");
        expect(normalizeCatName("cat: Foo_bar")).toBe("Foo bar");
        expect(normalizeCatName("分類:Bar")).toBe("Bar");
        expect(normalizeCatName("Foo_bar")).toBe("Foo bar");
    });

    it("空输入返回空串", () => {
        expect(normalizeCatName("")).toBe("");
        expect(normalizeCatName("   ")).toBe("");
    });

    it("折叠连续空白与下划线", () => {
        expect(normalizeCatName(" Category :  Foo__bar   baz ")).toBe("Foo bar baz");
        expect(normalizeCatName("Foo\tBar")).toBe("Foo Bar");
    });
});

describe("validateCategoryTitle", () => {
    it("规范化分类名并返回主文本（首字母大写）", () => {
        expect(validateCategoryTitle("Foo")).toBe("Foo");
        expect(validateCategoryTitle("foo")).toBe("Foo");
        expect(validateCategoryTitle("Category:Foo")).toBe("Foo");
        expect(validateCategoryTitle("分类:foo_bar")).toBe("Foo bar");
    });

    it("空标题返回 null", () => {
        expect(validateCategoryTitle("")).toBeNull();
        expect(validateCategoryTitle("Category:")).toBeNull();
    });

    it("包含非法字符返回 null", () => {
        expect(validateCategoryTitle("Foo|Bar")).toBeNull();
        expect(validateCategoryTitle("Foo#Bar")).toBeNull();
        expect(validateCategoryTitle("[[Foo]]")).toBeNull();
        expect(validateCategoryTitle("Foo{bar}")).toBeNull();
        expect(validateCategoryTitle("Foo\u0001Bar")).toBeNull();
    });

    it("其他命名空间的标题返回 null", () => {
        expect(validateCategoryTitle("File:Foo")).toBeNull();
        expect(validateCategoryTitle("Template:Foo")).toBeNull();
    });
});

describe("buildCategoryRegex", () => {
    /** 每次 test 前复位 lastIndex：正则有 g 标志，直接连续 test 会受上一次匹配位置影响。 */
    const isMatch = (regex: RegExp | null, text: string): boolean => {
        if (!regex) {
            return false;
        }
        regex.lastIndex = 0;
        return regex.test(text);
    };

    it("空分类名返回 null", () => {
        expect(buildCategoryRegex("")).toBeNull();
        expect(buildCategoryRegex("Category:")).toBeNull();
    });

    it("不用 i 标志，命名空间前缀逐字母兼容大小写", () => {
        const regex = buildCategoryRegex("Foo");
        expect(regex).not.toBeNull();
        expect(regex?.flags).not.toContain("i");
        expect(isMatch(regex, "[[Category:Foo]]")).toBe(true);
        expect(isMatch(regex, "[[category:Foo]]")).toBe(true);
        expect(isMatch(regex, "[[CATEGORY:Foo]]")).toBe(true);
        expect(isMatch(regex, "[[Cat:Foo]]")).toBe(true);
        expect(isMatch(regex, "[[cAt:Foo]]")).toBe(true);
        expect(isMatch(regex, "[[分类:Foo]]")).toBe(true);
        expect(isMatch(regex, "[[分類:Foo]]")).toBe(true);
    });

    it("只兼容首字母大小写，其余字符严格区分", () => {
        const regex = buildCategoryRegex("Foo");
        expect(isMatch(regex, "[[Category:foo]]")).toBe(true);
        expect(isMatch(regex, "[[Category:FOO]]")).toBe(false);
        expect(isMatch(regex, "[[Category:FOo]]")).toBe(false);
        const mixed = buildCategoryRegex("FBar");
        expect(isMatch(mixed, "[[Category:fBar]]")).toBe(true);
        expect(isMatch(mixed, "[[Category:fbar]]")).toBe(false);
    });

    it("空格与下划线等价", () => {
        const regex = buildCategoryRegex("Foo bar");
        expect(isMatch(regex, "[[Category:Foo bar]]")).toBe(true);
        expect(isMatch(regex, "[[Category:Foo_bar]]")).toBe(true);
        expect(isMatch(regex, "[[Category:Foo  bar]]")).toBe(true);
    });

    it("捕获 sortkey", () => {
        const regex = buildCategoryRegex("Foo");
        const match = regex?.exec("text [[Category:Foo|Key]]");
        expect(match?.[1]).toBe("|Key");
    });

    it("不匹配其他命名空间", () => {
        const regex = buildCategoryRegex("Foo");
        expect(isMatch(regex, "[[File:Foo]]")).toBe(false);
        expect(isMatch(regex, "Category:Foo")).toBe(false);
    });
});

describe("sameCategory", () => {
    it("规范化后首字母不区分大小写", () => {
        expect(sameCategory("Foo", "foo")).toBe(true);
        expect(sameCategory("Category:Foo", "Foo")).toBe(true);
        expect(sameCategory("Foo bar", "Foo_bar")).toBe(true);
    });

    it("非首字母严格区分大小写", () => {
        expect(sameCategory("Foo", "FOO")).toBe(false);
        expect(sameCategory("Foo", "Fooo")).toBe(false);
    });

    it("空分类名不相等", () => {
        expect(sameCategory("", "")).toBe(false);
        expect(sameCategory("Foo", "")).toBe(false);
    });
});

describe("computeNewWikitext：add", () => {
    it("空文本追加分类时不产生前导换行", () => {
        expect(computeNewWikitext({ text: "", mode: "add", sourceCat: "", targetCat: "Foo" })).toEqual({
            status: "ok",
            text: "[[Category:Foo]]\n",
        });
        expect(computeNewWikitext({ text: " \n\t", mode: "add", sourceCat: "", targetCat: "Foo" })).toEqual({
            status: "ok",
            text: "[[Category:Foo]]\n",
        });
    });

    it("正文末尾追加分类", () => {
        expect(computeNewWikitext({ text: "text", mode: "add", sourceCat: "", targetCat: "Foo" })).toEqual({
            status: "ok",
            text: "text\n[[Category:Foo]]\n",
        });
        expect(computeNewWikitext({ text: "text\n\n", mode: "add", sourceCat: "", targetCat: "Foo" })).toEqual({
            status: "ok",
            text: "text\n[[Category:Foo]]\n",
        });
    });

    it("已在目标分类时跳过", () => {
        const text = "text\n[[Category:Foo]]";
        expect(computeNewWikitext({ text, mode: "add", sourceCat: "", targetCat: "Foo" })).toEqual({
            status: "skipped-already",
            text,
        });
    });

    it("目标分类非法时返回 invalid-target", () => {
        const text = "text";
        expect(computeNewWikitext({ text, mode: "add", sourceCat: "", targetCat: "Foo|Bar" })).toEqual({
            status: "invalid-target",
            text,
        });
    });
});

describe("computeNewWikitext：copy", () => {
    it("在第一条源分类链接后插入目标分类", () => {
        const text = "text\n[[Category:Source]]";
        expect(computeNewWikitext({ text, mode: "copy", sourceCat: "Source", targetCat: "Target" }).text)
            .toBe("text\n[[Category:Source]]\n[[Category:Target]]");
    });

    it("保留源分类的 sortkey 不变", () => {
        const text = "[[Category:Source|Key]]";
        expect(computeNewWikitext({ text, mode: "copy", sourceCat: "Source", targetCat: "Target" }).text)
            .toBe("[[Category:Source|Key]]\n[[Category:Target]]");
    });

    it("找不到源分类时追加到页尾", () => {
        expect(computeNewWikitext({ text: "text", mode: "copy", sourceCat: "Source", targetCat: "Target" }).text)
            .toBe("text\n[[Category:Target]]\n");
    });

    it("目标分类已存在时跳过", () => {
        const text = "[[Category:Target]]";
        expect(computeNewWikitext({ text, mode: "copy", sourceCat: "Source", targetCat: "Target" })).toEqual({
            status: "skipped-already",
            text,
        });
    });
});

describe("computeNewWikitext：move", () => {
    it("替换源分类并保留 sortkey", () => {
        const text = "text\n[[Category:Source|Key]]";
        expect(computeNewWikitext({ text, mode: "move", sourceCat: "Source", targetCat: "Target" })).toEqual({
            status: "ok",
            text: "text\n[[Category:Target|Key]]",
        });
    });

    it("删除其余重复的源分类", () => {
        const text = "[[Category:Source|A]]\n[[Category:Source|B]]";
        expect(computeNewWikitext({ text, mode: "move", sourceCat: "Source", targetCat: "Target" }).text)
            .toBe("[[Category:Target|A]]\n");
    });

    it("找不到源分类时 skipped-not-found", () => {
        const text = "text";
        expect(computeNewWikitext({ text, mode: "move", sourceCat: "Source", targetCat: "Target" })).toEqual({
            status: "skipped-not-found",
            text,
        });
    });

    it("目标分类已在页面中时只删除源分类", () => {
        const text = "[[Category:Source]]\n\n\n[[Category:Target]]";
        expect(computeNewWikitext({ text, mode: "move", sourceCat: "Source", targetCat: "Target" })).toEqual({
            status: "ok",
            text: "\n\n[[Category:Target]]",
        });
    });

    it("A3：移动到同一分类是 no-op，不删除源链接", () => {
        const text = "text\n[[Category:Foo|Key]]";
        expect(computeNewWikitext({ text, mode: "move", sourceCat: "Foo", targetCat: "foo" })).toEqual({
            status: "skipped-already",
            text,
        });
        expect(computeNewWikitext({ text, mode: "move", sourceCat: "Category:Foo", targetCat: "Foo" })).toEqual({
            status: "skipped-already",
            text,
        });
    });
});

describe("computeNewWikitext：remove", () => {
    it("删除全部分类链接并压缩空行", () => {
        const text = "a\n[[Category:Source]]\n\n\nb\n[[Category:Source|Key]]\n";
        expect(computeNewWikitext({ text, mode: "remove", sourceCat: "Source", targetCat: "" })).toEqual({
            status: "ok",
            text: "a\n\nb\n\n",
        });
    });

    it("找不到源分类时 skipped-not-found", () => {
        const text = "text";
        expect(computeNewWikitext({ text, mode: "remove", sourceCat: "Source", targetCat: "" })).toEqual({
            status: "skipped-not-found",
            text,
        });
    });

    it("remove 模式忽略 targetCat", () => {
        const text = "[[Category:Source]]";
        expect(computeNewWikitext({ text, mode: "remove", sourceCat: "Source", targetCat: "Target" })).toEqual({
            status: "ok",
            text: "",
        });
    });
});

describe("verifyCommittedOnServer", () => {
    it("add / copy：目标分类已出现即视为提交成功", () => {
        expect(verifyCommittedOnServer({
            latestText: "[[Category:Target]]",
            mode: "add",
            sourceCat: "",
            targetCat: "Target",
        })).toBe(true);
        expect(verifyCommittedOnServer({
            latestText: "[[Category:Source]]",
            mode: "copy",
            sourceCat: "Source",
            targetCat: "Target",
        })).toBe(false);
    });

    it("move：目标出现且源分类消失才算提交成功", () => {
        expect(verifyCommittedOnServer({
            latestText: "[[Category:Target]]",
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
        })).toBe(true);
        expect(verifyCommittedOnServer({
            latestText: "[[Category:Source]]\n[[Category:Target]]",
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
        })).toBe(false);
    });

    it("remove：源分类消失即视为提交成功", () => {
        expect(verifyCommittedOnServer({
            latestText: "text",
            mode: "remove",
            sourceCat: "Source",
            targetCat: "",
        })).toBe(true);
        expect(verifyCommittedOnServer({
            latestText: "[[Category:Source]]",
            mode: "remove",
            sourceCat: "Source",
            targetCat: "",
        })).toBe(false);
    });
});

describe("extractCategoryNames", () => {
    it("提取并去重所有合法分类名（忽略 sortkey 与非分类链接）", () => {
        const text = [
            "[[File:Example.png|thumb]]",
            "[[Category:英雄聯盟競技賽事|2018]]",
            "[[分類:英雄聯盟競技賽事]]",
            "[[cat:foo_bar|key]]",
            "[[分类:无效#标题]]",
        ].join("\n");
        expect(extractCategoryNames(text)).toEqual([
            "英雄聯盟競技賽事",
            "foo bar",
        ]);
    });

    it("忽略 HTML 注释与 <nowiki>/<pre>/<syntaxhighlight> 及冒号链接中的分类", () => {
        const text = [
            "<!-- [[Category:Commented]] -->",
            "<nowiki>[[Category:NowikiCat]]</nowiki>",
            "<NOWIKI attr='1'>[[Category:UpperNowiki]]</NOWIKI>",
            "<pre>[[Category:InPre]]</pre>",
            "<syntaxhighlight lang='wikitext'>[[Category:Sample]]</syntaxhighlight>",
            "[[:Category:LinkedOnly]]",
            "[[Category:Active]]",
        ].join("\n");
        expect(extractCategoryNames(text)).toEqual(["Active"]);
    });

    it("遇到 İ 等大小写长度变化字符时仍保持准确偏移，不误放行或错位遮罩", () => {
        const text = "İİİ <nowiki>[[Category:InNowiki]]</nowiki>\n[[Category:RealCat]]";
        expect(extractCategoryNames(text)).toEqual(["RealCat"]);
        const removed = computeNewWikitext({
            text,
            mode: "remove",
            sourceCat: "InNowiki",
            targetCat: "",
        });
        expect(removed.status).toBe("skipped-not-found");
    });

    it("分类名中间夹带 HTML 注释时不拼成空格，且 extract 与 compute 判定一致", () => {
        const text = "[[Category:Foo<!-- comment -->Bar]]";
        expect(extractCategoryNames(text)).toEqual(["FooBar"]);
        expect(computeNewWikitext({
            text,
            mode: "remove",
            sourceCat: "Foo Bar",
            targetCat: "",
        }).status).toBe("skipped-not-found");

        const removed = computeNewWikitext({
            text: "Body\n[[Category:Foo<!--c-->]]\n",
            mode: "remove",
            sourceCat: "Foo",
            targetCat: "",
        });
        expect(removed.status).toBe("ok");
        expect(removed.text).toBe("Body\n\n");

        const added = computeNewWikitext({
            text: "Body\n[[Category:Foo<!--c-->]]\n",
            mode: "add",
            sourceCat: "",
            targetCat: "Foo",
        });
        expect(added.status).toBe("skipped-already");
    });

    it("紧邻 ]] 后的注释在 move/remove 时完整保留，排序键中的 <nowiki/> 与 <pre> 不丢失且不泄出占位符", () => {
        const movedComment = computeNewWikitext({
            text: "[[Category:Source]]<!--keep-->",
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
        });
        expect(movedComment.status).toBe("ok");
        expect(movedComment.text).toBe("[[Category:Target]]<!--keep-->");

        const removedComment = computeNewWikitext({
            text: "[[Category:Source]]<!-- 已废弃 -->\n",
            mode: "remove",
            sourceCat: "Source",
            targetCat: "",
        });
        expect(removedComment.status).toBe("ok");
        expect(removedComment.text).toBe("<!-- 已废弃 -->\n");

        const movedSortkey = computeNewWikitext({
            text: "[[Category:Source|k<nowiki/>x]]\n[[Category:Source|<pre>z</pre>]]",
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
        });
        expect(movedSortkey.status).toBe("ok");
        expect(movedSortkey.text).toBe("[[Category:Target|k<nowiki/>x]]\n");
        expect(movedSortkey.text).not.toContain("\u0001");
    });

    it("extract 与 compute 对注释拆分的 [[/]] 及换行分类名判定一致，且重复未闭合管道保持线性耗时", () => {
        const splitBracket = "[<!--c-->[Category:Foo]]\n[[Category:Foo]<!--c-->]";
        expect(extractCategoryNames(splitBracket)).toEqual([]);
        expect(computeNewWikitext({
            text: splitBracket,
            mode: "remove",
            sourceCat: "Foo",
            targetCat: "",
        }).status).toBe("skipped-not-found");

        const newlineCat = "[[Category:A\nB]]";
        expect(extractCategoryNames(newlineCat)).toEqual(["A B"]);
        const removedNewline = computeNewWikitext({
            text: newlineCat,
            mode: "remove",
            sourceCat: "A B",
            targetCat: "",
        });
        expect(removedNewline.status).toBe("ok");
        expect(removedNewline.text).toBe("");

        const manyPipes = "[[Category:Source|".repeat(5000);
        const start = performance.now();
        expect(computeNewWikitext({
            text: manyPipes,
            mode: "remove",
            sourceCat: "Source",
            targetCat: "",
        }).status).toBe("skipped-not-found");
        expect(performance.now() - start).toBeLessThan(100);
    });

    it("遇到大量未闭合 [[Category: 前缀及末尾 ]] 时保持线性时间不卡死", () => {
        const malformed = `${"[[Category:".repeat(50000)}long text\n[[Category:RealCat]]`;
        const start = performance.now();
        expect(extractCategoryNames(malformed)).toEqual(["RealCat"]);
        expect(performance.now() - start).toBeLessThan(200);
    });

    it("computeNewWikitext 忽略注释与 nowiki 中的分类并移除所有 sourceVariants", () => {
        const text = [
            "<!-- [[Category:Source]] -->",
            "<nowiki>[[Category:Source]]</nowiki>",
            "[[Category:VariantA|K1]]",
            "[[Category:VariantB|K2]]",
        ].join("\n");
        const moved = computeNewWikitext({
            text,
            mode: "move",
            sourceCat: "Source",
            targetCat: "Target",
            sourceVariants: ["VariantA", "VariantB"],
        });
        expect(moved.status).toBe("ok");
        expect(moved.text).toBe([
            "<!-- [[Category:Source]] -->",
            "<nowiki>[[Category:Source]]</nowiki>",
            "[[Category:Target|K1]]",
            "",
        ].join("\n"));
    });
});
