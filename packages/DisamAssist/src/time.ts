/**
 * 将秒数格式化为 `HH:MM:SS` 或 `MM:SS`。
 * @param totalSeconds 总秒数。
 * @returns 格式化后的时间。
 */
export const secondsToHHMMSS = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const mmss = [Math.floor(totalSeconds % 3600 / 60), Math.floor(totalSeconds % 60)]
        .map((value) => String(value).padStart(2, "0"))
        .join(":");
    return hours >= 1 ? `${String(hours).padStart(2, "0")}:${mmss}` : mmss;
};
