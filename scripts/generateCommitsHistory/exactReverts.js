import { execFile } from "node:child_process";
import { isDeepStrictEqual, promisify } from "node:util";

const run = promisify(execFile);
const git = async (args, encoding = "utf8") => (await run("git", args, { encoding, maxBuffer: 32 * 1024 * 1024 })).stdout;

const readHistory = async () => {
    const fields = (await git(["log", "-z", "--format=%H%x00%P%x00%s%x00%b"])).split("\0");
    const history = [];
    for (let index = 0; index + 3 < fields.length; index += 4) {
        const [hash, parents, subject, body] = fields.slice(index, index + 4);
        history.push({ hash, parents: parents.split(" ").filter(Boolean), subject, body });
    }
    return history;
};

// Use exact object IDs and modes, including adds, deletes and binary changes.
// Disable rename inference and keep paths byte-for-byte with a NUL separator.
const readDelta = async (parent, hash, reverse = false) => {
    const fields = (await git(["diff", "--raw", "--no-abbrev", "--no-renames", "-z", parent, hash, "--"], "latin1")).split("\0");
    const paths = new Map();
    for (let index = 0; index + 1 < fields.length; index += 2) {
        const [oldMode, newMode, oldObject, newObject] = fields[index].slice(1).split(" ");
        paths.set(fields[index + 1], reverse
            ? [newMode, oldMode, newObject, oldObject]
            : [oldMode, newMode, oldObject, newObject]);
    }
    return paths;
};

const isAncestor = async (target, parent) => {
    try {
        await git(["merge-base", "--is-ancestor", target, parent]);
        return true;
    } catch (error) {
        if (error.code === 1) {
            return false;
        }
        throw error;
    }
};

export const findExactRevertPairs = async (history, read = readDelta, ancestor = isAncestor) => {
    const byHash = new Map(history.map((entry) => [entry.hash, entry]));
    const bySubject = new Map();
    for (const { subject, hash } of history) {
        bySubject.set(subject, bySubject.has(subject) ? null : hash);
    }
    const pairs = [];
    const uses = new Map();
    for (const { hash, parents, subject, body } of history) {
        if (parents.length !== 1) {
            continue;
        }
        const explicit = [...body.matchAll(/^This reverts commit ([0-9a-f]{40})\.$/gim)];
        // GitHub squash subjects quote the original PR number and may append the revert PR number.
        const quoted = /^Revert "(.* \(#\d+\))"(?: \(#\d+\))?$/i.exec(subject);
        const target = explicit.length === 1
            ? explicit[0][1].toLowerCase()
            : explicit.length === 0 && quoted ? bySubject.get(quoted[1]) : null;
        const original = byHash.get(target);
        if (target === hash || original?.parents.length !== 1 || !await ancestor(target, parents[0])) {
            continue;
        }
        const originalDelta = await read(original.parents[0], target);
        if (originalDelta.size === 0 || !isDeepStrictEqual(originalDelta, await read(parents[0], hash, true))) {
            continue;
        }
        pairs.push([target, hash]);
        for (const commit of [target, hash]) {
            uses.set(commit, (uses.get(commit) || 0) + 1);
        }
    }
    // A revert of a revert or competing matches leave the whole overlapping set counted.
    return pairs.filter((pair) => pair.every((hash) => uses.get(hash) === 1));
};

export const collectExactRevertPairs = async () => findExactRevertPairs(await readHistory());
