import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { expect, it } from "vitest";

const widgets = ["BatchCheckUser", "BatchDelete", "BatchEdit", "BatchMove", "BatchUndelete", "BatchUpload"];

it.each(widgets)("%s declares site-lib as a ResourceLoader dependency", async (name) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    const { window } = new JSDOM("", { runScripts: "outside-only" });
    try {
        window.eval(source);
        const [[dependencies]] = window.RLQ;
        expect(dependencies.filter((dependency) => dependency === "ext.gadget.site-lib")).toHaveLength(1);
    } finally {
        window.close();
    }
});
