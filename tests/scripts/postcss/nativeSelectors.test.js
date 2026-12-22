import { fileURLToPath } from "node:url";
import postcss from "postcss";
import loadPostcssConfig from "postcss-load-config";
import { describe, expect, it } from "vitest";

describe("PostCSS 原生选择器", () => {
    it("保留 :is() 的原生特异性，不生成用于补权重的虚构 ID", async () => {
        const { plugins, options } = await loadPostcssConfig({}, fileURLToPath(new URL("../../../", import.meta.url)));
        const selector = "html.dark :is(#topicpath, .infobox) a";
        const result = await postcss(plugins).process(`${selector} { color: red; }`, { ...options, from: undefined });
        const selectors = [];
        result.root.walkRules(({ selector: value }) => {
            selectors.push(value);
        });
        expect(selectors).toEqual([selector]);
        expect(result.warnings()).toEqual([]);
    });
});
