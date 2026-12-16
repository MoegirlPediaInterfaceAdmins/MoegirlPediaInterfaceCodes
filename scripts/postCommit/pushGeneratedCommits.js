/**
 * 不把旧基线上的生成文件 rebase 到新提交上。fetch 后到 push 之间仍可能发生竞争，
 * 因此保留非强推保护，且只有确认远端基线变化后才要求重新生成。
 */
export default async (git, upstream, base) => {
    const head = await git.revparse(["HEAD"]);
    const readRemoteTip = async () => {
        await git.fetch(["--prune"]);
        return git.revparse([upstream]);
    };
    if (await readRemoteTip() !== base) {
        return "stale";
    }
    if (head === base) {
        return "unchanged";
    }
    try {
        await git.push();
    } catch (error) {
        const remoteTip = await readRemoteTip();
        if (remoteTip === head) {
            return "pushed";
        }
        if (remoteTip !== base) {
            return "stale";
        }
        throw error;
    }
    return "pushed";
};
