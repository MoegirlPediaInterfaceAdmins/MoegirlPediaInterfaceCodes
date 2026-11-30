import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_TAG } from "../src/constants.ts";
import { appendTopic, postTopic } from "../src/send.ts";

describe("send.ts 的编辑标签与参数组装", () => {
    beforeEach(() => {
        vi.stubGlobal("mw", {
            config: {
                get: vi.fn((key: string) => key === "wgUserName" ? "Someone" : undefined),
            },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("postTopic 缺省携带 CHANGE_TAG，applyTag 为 false 时不传递 tags", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ discussiontoolsedit: { newrevid: 101 } });
        const api = { postWithToken } as unknown as mw.Api;

        const defaultResult = await postTopic({
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.11.29",
            wikitext: "body",
            api,
        });
        expect(defaultResult).toEqual({ ok: true, newrevid: 101 });
        expect(postWithToken).toHaveBeenNthCalledWith(1, "csrf", expect.objectContaining({
            action: "discussiontoolsedit",
            paction: "addtopic",
            page: "Example_talk",
            tags: CHANGE_TAG,
        }));

        await postTopic({
            page: "Example_talk",
            sectionTitle: "编辑请求 - Someone - 2026.11.29",
            wikitext: "body",
            applyTag: false,
            api,
        });
        const secondCallParams = postWithToken.mock.calls[1][1] as Record<string, unknown>;
        expect(Object.hasOwn(secondCallParams, "tags")).toBe(false);
    });

    it("appendTopic 缺省携带 CHANGE_TAG 与 nocreate，banAppeal 场景（allowCreate: true, applyTag: false）不带 nocreate 与 tags", async () => {
        const postWithToken = vi.fn().mockResolvedValue({ edit: { newrevid: 202 } });
        const api = { postWithToken } as unknown as mw.Api;

        const defaultResult = await appendTopic({
            page: "萌娘百科_talk:讨论版/权限变更",
            wikitext: "body",
            api,
        });
        expect(defaultResult).toEqual({ ok: true, newrevid: 202 });
        expect(postWithToken).toHaveBeenNthCalledWith(1, "csrf", expect.objectContaining({
            action: "edit",
            title: "萌娘百科_talk:讨论版/权限变更",
            section: "new",
            sectiontitle: "",
            text: "body",
            nocreate: true,
            tags: CHANGE_TAG,
        }));
        const firstCallParams = postWithToken.mock.calls[0][1] as Record<string, unknown>;
        expect(Object.hasOwn(firstCallParams, "appendtext")).toBe(false);

        await appendTopic({
            page: "User_talk:Someone",
            wikitext: "appeal body",
            allowCreate: true,
            applyTag: false,
            api,
        });
        const secondCallParams = postWithToken.mock.calls[1][1] as Record<string, unknown>;
        expect(secondCallParams).toMatchObject({
            action: "edit",
            title: "User_talk:Someone",
            section: "new",
            sectiontitle: "",
            text: "appeal body",
            assertuser: "Someone",
            watchlist: "nochange",
        });
        expect(Object.hasOwn(secondCallParams, "appendtext")).toBe(false);
        expect(Object.hasOwn(secondCallParams, "nocreate")).toBe(false);
        expect(Object.hasOwn(secondCallParams, "tags")).toBe(false);
    });
});
