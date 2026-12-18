/** 提交内容标识：任一字段变化都视为不同的提交。 */
interface SubmissionIdentity {
    targetUser: string;
    text: string;
    summary: string;
}

const submissionKey = ({ targetUser, text, summary }: SubmissionIdentity): string =>
    JSON.stringify([targetUser, text, summary]);

/**
 * 主表单会话内按目标用户、提交正文和编辑摘要记录「结果未知」说明。
 * 同一份提交重新进入预览时沿用未确认状态；内容变化后不继承旧提示。
 */
class AmbiguousSubmissionStore {
    #details = new Map<string, string>();

    /**
     * 读取该份提交最近一次「结果未知」的说明。
     * @param params 提交内容标识
     * @returns 未确认说明；没有记录时返回 null
     */
    public get(params: SubmissionIdentity): string | null {
        return this.#details.get(submissionKey(params)) ?? null;
    }

    /**
     * 记录该份提交最近一次「结果未知」的说明。
     * @param params 提交内容标识
     * @param detail 未确认说明
     */
    public set(params: SubmissionIdentity, detail: string): void {
        this.#details.set(submissionKey(params), detail);
    }
}

export { type SubmissionIdentity, AmbiguousSubmissionStore };
