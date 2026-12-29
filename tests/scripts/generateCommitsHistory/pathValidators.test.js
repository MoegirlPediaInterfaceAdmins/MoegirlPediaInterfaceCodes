import { describe, expect, it } from "vitest";
import { getChangeUnitKey, interfaceAdminPathValidator, parseNumstatPaths, pathValidator, renamePathValidator } from "#scripts/generateCommitsHistory/pathValidators.js";

describe("pathValidator", () => {
    it("src/ 下的路径通过校验", () => {
        expect(pathValidator("src/gadgets/Wikiplus/Gadget-Wikiplus.js")).toBe(true);
    });

    it("src/ 下的 json 页面路径通过校验", () => {
        expect(pathValidator("src/gadgets/UserMessages/Gadget-UserMessages.json")).toBe(true);
    });

    it("非 src/ 前缀的路径不通过", () => {
        expect(pathValidator("scripts/main.js")).toBe(false);
    });

    it("src/@types/ 黑名单内的类型声明不通过", () => {
        expect(pathValidator("src/@types/libCachedCode.d.ts")).toBe(false);
    });

    it("shared/ 下的源码通过校验，测试、声明和文档不通过", () => {
        expect(pathValidator("shared/MarkAsResolved/index.js")).toBe(true);
        expect(pathValidator("shared/mediawiki/errors.ts")).toBe(true);
        expect(pathValidator("shared/README.md")).toBe(false);
        expect(pathValidator("shared/mediawiki/errors.test.ts")).toBe(false);
        expect(pathValidator("shared/__tests__/errors.ts")).toBe(false);
        expect(pathValidator("shared/mediawiki/types.d.ts")).toBe(false);
    });
});

describe("getChangeUnitKey", () => {
    it("shared/ 源码与 packages/shared/ 归并到同一去重键", () => {
        expect(getChangeUnitKey("shared/MarkAsResolved/index.js")).toBe("package:shared");
        expect(getChangeUnitKey("shared/mediawiki/errors.ts")).toBe("package:shared");
        expect(getChangeUnitKey("packages/shared/src/mediawiki/errors.ts")).toBe("package:shared");
        expect(getChangeUnitKey("shared/README.md")).toBe("shared/README.md");
    });
});

describe("renamePathValidator", () => {
    it("直接是 src/ 路径时原样通过", () => {
        expect(renamePathValidator("src/gadgets/A.js")).toBe(true);
    });

    it("非 src/ 路径且无重命名标记时不通过", () => {
        expect(renamePathValidator("scripts/a.js")).toBe(false);
    });

    it("同目录花括号重命名（{a => b}）解析后为 src 路径时通过", () => {
        expect(renamePathValidator("src/gadgets/{A.js => B.js}")).toBe(true);
    });

    it("同目录花括号重命名两侧均非 src 时不通过", () => {
        expect(renamePathValidator("scripts/{a.js => b.js}")).toBe(false);
    });

    it("花括号外的公共前缀参与两侧路径拼接", () => {
        expect(renamePathValidator("src/{gadgets/A.js => lib/B.js}")).toBe(true);
    });

    it("完全不同路径的全量重命名（a => b）目标侧为 src 时通过", () => {
        expect(renamePathValidator("scripts/a.js => src/a.js")).toBe(true);
    });

    it("全量重命名来源侧为 src 时通过", () => {
        expect(renamePathValidator("src/a.js => scripts/a.js")).toBe(true);
    });

    it("全量重命名两侧均非 src 时不通过", () => {
        expect(renamePathValidator("scripts/a.js => docs/a.js")).toBe(false);
    });

    it("含 => 但无空格分隔与花括号的 malformed 输入抛出 TypeError", () => {
        expect(() => renamePathValidator("foo=>bar")).toThrow(TypeError);
    });
});

describe("parseNumstatPaths", () => {
    it("解析每行增删之后的路径", () => {
        expect(parseNumstatPaths("1\t2\tsrc/a.js\n0\t0\tsrc/b.js")).toEqual(["src/a.js", "src/b.js"]);
    });

    it("过滤空行与纯空白行", () => {
        expect(parseNumstatPaths("1\t2\tsrc/a.js\n   \n\n3\t4\tsrc/b.js\n")).toEqual(["src/a.js", "src/b.js"]);
    });

    it("含空格的路径按最后一个制表符整体取出", () => {
        expect(parseNumstatPaths("5\t6\tsrc/has space.js")).toEqual(["src/has space.js"]);
    });

    it("重命名行原样返回整段路径", () => {
        expect(parseNumstatPaths("0\t0\tsrc/gadgets/{A.js => B.js}")).toEqual(["src/gadgets/{A.js => B.js}"]);
    });

    it("空字符串返回空数组", () => {
        expect(parseNumstatPaths("")).toEqual([]);
    });
});

describe("interfaceAdminPathValidator", () => {
    it.each([
        "packages/Example/src/entry.ts",
        "packages/Example/src/typing.d.ts-helper.ts",
        "packages/Example/src/test-utils/entry.ts",
        "src/gadgets/Example/Gadget-Example.css",
        "src/groups/commons/x.js",
        "packages/Example/src/a.scss",
        "packages/Example/src/a.vue",
        "packages/Example/src/a.less",
        "shared/MarkAsResolved/index.js",
        "shared/mediawiki/errors.ts",
    ])("统计可部署的源码路径 %s", (file) => {
        expect(interfaceAdminPathValidator(file)).toBe(true);
    });

    it.each([
        "packages/Example/src/test/entry.ts",
        "packages/Example/src/tests/entry.ts",
        "packages/Example/src/__tests__/entry.ts",
        "packages/Example/src/__mocks__/entry.ts",
        "packages/Example/src/test.ts",
        "packages/Example/src/entry.test.ts",
        "packages/Example/src/entry.spec.tsx",
        "packages/Example/src/entry.d.ts",
        "packages/Example/src/a.json",
        "packages/Example/src/a.md",
        "shared/README.md",
        "shared/tests/errors.test.ts",
        "shared/mediawiki/errors.test.ts",
        "shared/mediawiki/types.d.ts",
    ])("不统计源码包中的非发布路径 %s", (file) => {
        expect(interfaceAdminPathValidator(file)).toBe(false);
    });

    it("重命名任一侧是可部署源码时统计", () => {
        expect(interfaceAdminPathValidator("packages/Example/src/{entry.test.ts => entry.ts}")).toBe(true);
        expect(interfaceAdminPathValidator("packages/Example/src/{entry.test.ts => entry.spec.ts}")).toBe(false);
    });
});
