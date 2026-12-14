"use strict";
window.RLQ ||= [];
window.RLQ.push([["moment", "jquery"], () => {
    const format = "YYYY[年]MM[月]DD[日 ]HH[:]mm[ ]Z";
    const fromNow = (then) => {
        const now = moment();
        const isBefore = then.isBefore(now);
        const monthsHave31Days = [0, 2, 4, 6, 7, 9, 11]; // 月份从0开始
        let year = isBefore ? now.year() - then.year() : then.year() - now.year(),
            month = isBefore ? now.month() - then.month() : then.month() - now.month(),
            day = isBefore ? now.date() - then.date() : then.date() - now.date(),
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
            month--;
            if (monthsHave31Days.includes((isBefore ? then : now).month())) {
                day += 31;
            } else if ((isBefore ? then : now).month() === 1) {
                if ((isBefore ? then : now).year() % 4 === 0) {
                    day += 29;
                } else {
                    day += 28;
                }
            } else {
                day += 30;
            }
        }
        if (month < 0) {
            year--;
            month += 12;
        }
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
        return result.replace(/(\d) /g, "$1");
    };
    $(".votebox").each(function () {
        const self = $(this),
            localTime = moment.unix(+self.find(".UTCStartTime")[0].dataset.utcStartTime),
            UTCTime = localTime.clone().utc(),
            duration = +self.find(".UTCStartTime")[0].dataset.duration;
        const UTCEndTime = UTCTime.clone().add(duration, "d"),
            LocalEndTime = localTime.clone().add(duration, "d");
        if (!UTCTime || !Number.isInteger(duration) || !localTime || !UTCEndTime || !UTCTime.isValid() || !localTime.isValid() || !UTCEndTime.isValid() || !LocalEndTime.isValid()) {
            self.find(".loading").css("color", "red").text("发生了致命错误！");
            self.addClass("disabled");
            return;
        }
        self.find(".startTimeInUTC").text(UTCTime.format(format));
        self.find(".startTimeInCST").text(localTime.format(format));
        self.find(".endTimeInUTC").text(UTCEndTime.format(format));
        self.find(".endTimeInCST").text(LocalEndTime.format(format));
        self.data("UTCEndTime", UTCEndTime.unix());
        self.find(".loading").remove();
        if (UTCEndTime.isAfter()) {
            self.find(".voting").show();
            self.find(".voted").hide();
            self.find(".votingtime").text(fromNow(UTCEndTime));
        } else {
            self.find(".voted").show();
            self.find(".voting").hide();
        }
    });
    window.setInterval(() => {
        $(".votebox:not(.disabled)").each(function () {
            const self = $(this),
                time = moment.unix(self.data("UTCEndTime"));
            if (!time || !time.isValid()) {
                self.find(".votingtime").css("color", "red").text("（发生了致命错误！）");
                self.addClass("disabled");
                return;
            }
            if (time.isAfter()) {
                self.find(".voting").show();
                self.find(".voted").hide();
                self.find(".votingtime").text(fromNow(time));
            } else {
                self.find(".voted").show();
                self.find(".voting").hide();
            }
        });
    }, 1000);
}]);
