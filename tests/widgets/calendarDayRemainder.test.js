import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import moment from "moment";
import { expect, it } from "vitest";

const render = async (name, html, now, selector, refreshTime) => {
    const source = await readFile(new URL(`../../widgets/zh/${name}/script.js`, import.meta.url), "utf8");
    const { window } = new JSDOM(html, { runScripts: "outside-only" });
    const originalNow = moment.now;
    try {
        let refresh;
        moment.now = () => Date.parse(now);
        Object.assign(window, {
            $: jQueryFactory(window),
            moment,
            setInterval: (update) => {
                refresh = update;
                return 1;
            },
        });
        window.eval(source);
        window.RLQ[0][1]();
        if (refreshTime) {
            moment.now = () => Date.parse(refreshTime);
            refresh();
        }
        return window.$(selector).text();
    } finally {
        moment.now = originalNow;
        window.close();
    }
};

it.each([
    ["2025-02-20T12:00:00", "2025-04-10T12:00:00", "还剩1月21日0小时0分0秒"],
    ["2024-01-31T12:00:00", "2024-03-01T12:00:00", "还剩1月1日0小时0分0秒"],
    ["2100-01-31T12:00:00", "2100-03-01T12:00:00", "还剩1月1日0小时0分0秒"],
    ["2024-02-29T12:00:00", "2024-01-31T12:00:00", "1月0日0小时0分0秒前"],
    ["2024-01-31T12:00:00", "2024-02-29T11:59:59", "还剩28日23小时59分59秒"],
    ["2025-09-15T10:00:00", "2025-10-18T13:00:00", "还剩1月3日3小时0分0秒"],
    ["2025-09-15T10:00:00", "2025-09-15T10:00:00", "就是现在！"],
])("renders Countdown for %s → %s", async (now, target, expected) => {
    expect(await render("Countdown", `<span class="countdownNode" data-target="${target}"></span>`, now, ".countdownNode")).toBe(expected);
});

it("renders TimeSinceLastEdit across February and March", async () => {
    const lastEdit = Date.parse("2025-02-20T12:00:00") / 1000 + 28800;
    const html = `<span class="lastEditTime" data-last-edit-time="${lastEdit}"></span>`;
    expect(await render("TimeSinceLastEdit", html, "2025-04-10T12:00:00", ".lastEditTime")).toBe("1个月21天0小时0分0秒前");
});

it("renders UserStatus on a clamped leap-day anniversary", async () => {
    const lastUpdate = Date.parse("2024-01-31T12:00:00") / 1000;
    const html = `<div class="UserStatusLastUpdated" data-unix-timestamp="${lastUpdate}"><span class="UserStatusLastUpdatedInterval"></span></div>`;
    expect(await render("UserStatus", html, "2024-02-29T12:00:00", ".UserStatusLastUpdatedInterval", "2024-02-29T12:00:00")).toBe("1月0天00小时00分00秒前");
});

it("renders and refreshes Vote across months", async () => {
    const start = Date.parse("2025-02-20T12:00:00Z") / 1000;
    const html = `<div class="votebox"><span class="UTCStartTime" data-utc-start-time="${start}" data-duration="49"></span><span class="votingtime"></span></div>`;
    // 初次渲染读取 UTC 截止时间，定时刷新读取本地截止时间。
    const now = "2025-02-20T12:00:00";
    const localEnd = moment.unix(start).utc().add(49, "days").local();
    const refreshTime = localEnd.clone().subtract(1, "day").toISOString();
    expect(await render("Vote", html, now, ".votingtime")).toBe("1月21日0小时0分0秒");
    expect(await render("Vote", html, now, ".votingtime", refreshTime)).toBe("1日0小时0分0秒");
});
