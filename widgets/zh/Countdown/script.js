"use strict";
window.RLQ ||= [];
window.RLQ.push([["moment", "jquery"], () => {
    const fromNow = (then, before, after, on) => {
        const now = moment();
        const isBefore = then.isBefore(now);
        const start = isBefore ? then : now;
        const end = isBefore ? now : then;
        const monthOffset = (end.year() - start.year()) * 12 + end.month() - start.month();
        // 先按整月推进起点；目标月份较短时，Moment 会将日期限制在月底。
        const anchor = start.clone().add(monthOffset, "months");
        let months = monthOffset,
            day = end.date() - anchor.date(),
            hour = isBefore ? now.hour() - then.hour() : then.hour() - now.hour(),
            minute = isBefore ? now.minute() - then.minute() : then.minute() - now.minute(),
            second = isBefore ? now.second() - then.second() : then.second() - now.second();
        if (second < 0) {
            minute--;
            second += 60;
        }
        if (minute < 0) {
            hour--;
            minute += 60;
        }
        if (hour < 0) {
            day--;
            hour += 24;
        }
        if (day < 0) {
            months--;
            const previousAnchor = start.clone().add(months, "months");
            day += anchor.date() + previousAnchor.daysInMonth() - previousAnchor.date();
        }
        const year = Math.floor(months / 12);
        const month = months - year * 12;
        let result = "";
        if (year > 0) {
            result += `${year}年`;
        }
        if (month > 0) {
            result += `${month}月`;
        } else if (result !== "") {
            result += `${0}月`;
        }
        if (day > 0) {
            result += `${day}日`;
        } else if (result !== "") {
            result += `${0}日`;
        }
        if (hour > 0) {
            result += `${hour}小时`;
        } else if (result !== "") {
            result += `${0}小时`;
        }
        if (minute > 0) {
            result += `${minute}分`;
        } else if (result !== "") {
            result += `${0}分`;
        }
        if (second > 0) {
            result += `${second}秒`;
        } else if (result !== "") {
            result += `${0}秒`;
        }
        return (result === "" ? on : isBefore ? before : after).replace("$1", result.replace(/(\d) /g, "$1"));
    };
    const targets = new WeakMap();
    const run = () => {
        $(".countdownNode:not(.disabled)").each((_, ele) => {
            const self = $(ele);
            let time = targets.get(ele);
            if (!time) {
                time = moment(ele.dataset.target || null);
                if (!time.isValid()) {
                    self.addClass("error disabled").text("（发生了致命错误！）");
                    return;
                }
                targets.set(ele, time);
            }
            self.text(fromNow(time, ele.dataset.before || "$1前", ele.dataset.after || "还剩$1", ele.dataset.on || "就是现在！"));
        });
    };
    run();
    window.setInterval(run, 1000);
}]);
