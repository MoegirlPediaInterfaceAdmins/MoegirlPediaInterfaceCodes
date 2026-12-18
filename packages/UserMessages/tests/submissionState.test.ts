import { describe, expect, it } from "vitest";

import { AmbiguousSubmissionStore } from "#packages/UserMessages/src/submissionState.ts";

describe("AmbiguousSubmissionStore", () => {
    const base = { targetUser: "Example", text: "body", summary: "summary" };

    it("按目标用户、正文和编辑摘要记录结果未知说明", () => {
        const store = new AmbiguousSubmissionStore();
        expect(store.get(base)).toBeNull();
        store.set(base, "detail");
        expect(store.get({ ...base })).toBe("detail");
    });

    it("任一提交字段变化都不继承旧的结果未知说明", () => {
        const store = new AmbiguousSubmissionStore();
        store.set(base, "detail");
        expect(store.get({ ...base, targetUser: "Other" })).toBeNull();
        expect(store.get({ ...base, text: "other body" })).toBeNull();
        expect(store.get({ ...base, summary: "other summary" })).toBeNull();
    });
});
