// GitHub CODEOWNERS 的路径匹配为大小写敏感，最后一条匹配胜出。
// 与 gitignore 不同，docs/* 不匹配更深的文件，且不支持 !、字符范围。
const compilePattern = (pattern) => {
    const anchored = pattern.startsWith("/") || pattern.replace(/\/$/, "").includes("/");
    const directory = pattern.endsWith("/");
    const value = pattern.replace(/^\//, "").replace(/\/$/, "");
    if (!value || /[![\]\\]/.test(value)) {
        return null;
    }
    const expression = value.split("/").map((part, index, parts) => {
        if (part === "**") {
            return index === parts.length - 1 ? ".*" : "(?:[^/]+/)*";
        }
        return RegExp.escape(part).replace(/\\\*/g, "[^/]*").replace(/\\\?/g, "[^/]")
            + (index === parts.length - 1 ? "" : "/");
    }).join("");
    // 无通配符的末段也可能指向一个目录，如 /apps/github。
    const descendants = directory ? "/.+" : /[*?]/.test(value.split("/").at(-1)) ? "" : "(?:/.+)?";
    return new RegExp(`^${anchored ? "" : "(?:.*/)?"}${expression}${descendants}$`);
};

export const parseCodeOwners = (source) => source.split(/\r?\n/).flatMap((line) => {
    const [pattern, ...owners] = line.replace(/(?:^|\s)#.*$/, "").trim().split(/\s+/);
    const matcher = compilePattern(pattern);
    if (!matcher || owners.some((owner) => !/^@[\w-]+(?:\/[\w-]+)?$|^[^@\s]+@[^@\s]+$/.test(owner))) {
        return [];
    }
    return [{ matcher, owners }];
});

export const ownersForPath = (rules, filename) => rules.findLast(({ matcher }) => matcher.test(filename))?.owners ?? [];
