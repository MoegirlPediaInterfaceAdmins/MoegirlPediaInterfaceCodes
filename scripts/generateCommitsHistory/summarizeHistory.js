const DAY = 24 * 60 * 60 * 1000;
// 起点按北京时间对齐到 0 点。CI 运行在 UTC，这里用固定偏移计算，不读取运行环境的时区
const BEIJING_OFFSET = 8 * 60 * 60 * 1000;

/**
 * @param { number } value
 * @returns { string } 不足两位时补零
 */
const pad = (value) => String(value).padStart(2, "0");

/**
 * 把时刻写成带 +08:00 的 ISO 8601 字符串。
 * @param { number } time 毫秒时间戳
 * @returns { string } 形如 "2026-12-02T08:00:00+08:00"
 */
const formatBeijingTime = (time) => {
    const shifted = new Date(time + BEIJING_OFFSET);
    const date = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
    const clock = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`;
    return `${date}T${clock}+08:00`;
};

// 「N 天内」从生成时刻所在日（北京时间）0 点往前推 N 天算起，即覆盖 N 个整天加当天
const startOfDay = (time) => {
    const shifted = new Date(time + BEIJING_OFFSET);
    return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - BEIJING_OFFSET;
};

/**
 * 把逐提交的归属记录汇总成三个时间范围的编辑计数，即 GHIAHistory.json 的完整内容。
 * 时间范围只在生成时计算一次，Gadget-queryContributions 直接读取结果；起点的口径写在
 * since 里，两边新增或调整时间范围时必须同步修改。
 * @param { Record<string, { datetime: string, changedFiles: number }[]> } interfaceCommits 界面代码（src/、packages/）的逐提交记录
 * @param { Record<string, { datetime: string, changedFiles: number }[]> } widgetCommits Widget 源目录的逐提交记录
 * @param { number } now 生成时刻（毫秒时间戳），两个起点由它推算
 * @param { Record<string, { datetime: string, changedFiles: number }[]> } interfaceAdminCommits 只含会计入界面管理员专项活跃度的界面代码记录
 * @returns { { generatedAt: string, since: { "365d": string, "180d": string }, users: Record<string, { interface: Counts, widget: Counts, lastInterfaceAdminEdit: string | null }> } }
 * @typedef { { all: number, "365d": number, "180d": number } } Counts
 */
export default (interfaceCommits, widgetCommits, now, interfaceAdminCommits = {}) => {
    const today = startOfDay(now);
    const since = { "365d": today - 365 * DAY, "180d": today - 180 * DAY };
    const count = (commits = []) => {
        const counts = { all: 0, "365d": 0, "180d": 0 };
        for (const { datetime, changedFiles } of commits) {
            counts.all += changedFiles;
            if (Date.parse(datetime) >= since["365d"]) {
                counts["365d"] += changedFiles;
            }
            if (Date.parse(datetime) >= since["180d"]) {
                counts["180d"] += changedFiles;
            }
        }
        return counts;
    };
    // WikiBots 的 tasks/moegirl/lib/maintainer-helper.ts 读取 lastInterfaceAdminEdit；字段或格式变更须同步。
    const users = {};
    for (const username of [...new Set([...Object.keys(interfaceCommits), ...Object.keys(widgetCommits)])].sort()) {
        if (!username.startsWith("U:") || !username.slice(2).trim()) {
            continue;
        }
        let latest = -Infinity;
        for (const { datetime, changedFiles } of [...interfaceAdminCommits[username] || [], ...widgetCommits[username] || []]) {
            const timestamp = Date.parse(datetime);
            if (changedFiles > 0 && timestamp >= since["365d"] && timestamp > latest) {
                latest = timestamp;
            }
        }
        users[username] = {
            "interface": count(interfaceCommits[username]),
            widget: count(widgetCommits[username]),
            lastInterfaceAdminEdit: Number.isFinite(latest) ? formatBeijingTime(latest) : null,
        };
    }
    return {
        generatedAt: formatBeijingTime(now),
        since: { "365d": formatBeijingTime(since["365d"]), "180d": formatBeijingTime(since["180d"]) },
        users,
    };
};
