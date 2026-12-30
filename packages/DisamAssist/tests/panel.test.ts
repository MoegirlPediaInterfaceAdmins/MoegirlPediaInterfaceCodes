import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { compile, createApp, nextTick } from "vue";
import { parse } from "vue/compiler-sfc";
import { component } from "#packages/DisamAssist/src/app.ts";

vi.mock("#packages/DisamAssist/src/runtime.ts", async () => ({
    Vue: await import("vue"),
    Codex: {
        CdxCard: { template: '<div><slot name="title" /><slot name="description" /></div>' },
        CdxDialog: { props: ["open"], template: '<div v-if="open"><slot /></div>' },
        CdxField: { template: "<slot />" },
        CdxTextInput: { template: '<input @input="$emit(\'update:modelValue\', $event.target.value)">' },
        CdxButton: { template: "<button><slot /></button>" },
        CdxMessage: { template: "<slot />" },
        CdxProgressBar: { template: "<progress />" },
    },
}));

// 编译实际模板，确保 Vue 的事件修饰符也在测试范围内。
const source = readFileSync(join(import.meta.dirname, "..", "src", "Panel.vue"), "utf8");
const render = compile(parse(source).descriptor.template?.content ?? "");

test("输入法确认候选不拦截回车，普通回车提交后更新临时储存和复原状态", async () => {
    const start = document.createElement("button");
    vi.stubGlobal("wgULS", (text: string) => text);
    vi.stubGlobal("$", () => ({ on: vi.fn() }));
    vi.stubGlobal("mw", {
        config: { get: () => "星" },
        util: { addPortletLink: () => start, getUrl: () => "/A" },
        user: { getRights: vi.fn().mockResolvedValue([]) },
        Api: class {
            post = vi.fn().mockResolvedValue({
                query: { backlinks: [{ title: "A" }], pages: [{ title: "A", revisions: [{ content: "[[星]]", revid: 42 }] }] },
                parse: { text: "星" },
            });
        },
    });
    const host = document.createElement("div");
    const app = createApp({ ...component, render });
    app.mount(host);
    const button = (label: string) => {
        const found = [...host.querySelectorAll("button")].find((item) => item.textContent === label);
        if (!found) {
            throw new Error(label);
        }
        return found;
    };
    try {
        start.click();
        await vi.waitFor(() => button("链接到其它页面"));
        button("链接到其它页面").click();
        await nextTick();
        const input = host.querySelector("input");
        if (!input) {
            throw new Error("未打开目标输入框");
        }
        input.value = "天体";
        input.dispatchEvent(new Event("input"));
        const enter = (isComposing: boolean) => {
            const event = new KeyboardEvent("keydown", { key: "Enter", isComposing, cancelable: true, bubbles: true });
            input.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(enter(true)).toBe(false);
        await nextTick();
        expect(host.querySelector("input")).toBe(input);
        expect(button("复原").disabled).toBe(true);
        expect(enter(false)).toBe(true);
        await vi.waitFor(() => {
            expect(button("复原").disabled).toBe(false);
        });
        expect(host.querySelector("input")).toBeNull();
        expect(host.textContent).toContain("临时储存：1");
        button("复原").click();
        await nextTick();
        expect(host.textContent).toContain("临时储存：0");
        expect(button("复原").disabled).toBe(true);
        expect(host.textContent).toContain("[[星]]");
    } finally {
        app.unmount();
    }
});

test("加载失败时可跳过队首页面并继续处理下一页", async () => {
    const start = document.createElement("button");
    vi.stubGlobal("wgULS", (text: string) => text);
    vi.stubGlobal("$", () => ({ on: vi.fn() }));
    const post = vi.fn((params: { list?: string; prop?: string; titles?: string }) => {
        if (params.list === "backlinks") {
            return Promise.resolve({ query: { backlinks: [{ title: "A" }, { title: "B" }] } });
        }
        if (params.prop === "revisions") {
            return params.titles?.includes("A")
                ? Promise.reject(new Error("无法读取 A"))
                : Promise.resolve({ query: { pages: [{ title: "B", revisions: [{ content: "[[星]]", revid: 42 }] }] } });
        }
        return Promise.resolve({ parse: { text: "星" }, query: {} });
    });
    vi.stubGlobal("mw", {
        config: { get: () => "星" },
        util: { addPortletLink: () => start, getUrl: () => "/B" },
        user: { getRights: vi.fn().mockResolvedValue([]) },
        Api: class {
            post = post;
        },
    });
    const host = document.createElement("div");
    const app = createApp({ ...component, render });
    app.mount(host);
    try {
        start.click();
        await vi.waitFor(() => {
            expect(host.textContent).toContain("加载失败：A");
        });
        const button = [...host.querySelectorAll("button")].find((item) => item.textContent === "跳过当前页面");
        expect(button).toBeDefined();
        button?.click();
        await vi.waitFor(() => {
            expect(host.querySelector("a")?.textContent).toBe("B");
        });
        expect(host.textContent).not.toContain("跳过当前页面");
        expect(post).toHaveBeenCalledWith(expect.objectContaining({ prop: "revisions", titles: "B" }));
    } finally {
        app.unmount();
    }
});
