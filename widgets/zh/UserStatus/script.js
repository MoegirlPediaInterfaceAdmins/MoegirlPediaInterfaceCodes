"use strict";
window.RLQ ||= [];
window.RLQ.push([["moment", "jquery"], () => {
    const monthsHave31Days = [0, 2, 4, 6, 7, 9, 11]; // 月份从0开始
    setInterval(() => {
        $(".UserStatusLastUpdated").each((_, ele) => {
            const self = $(ele);
            const { dataset: { unixTimestamp } } = ele;
            const ut = moment(unixTimestamp * 1000);
            if (!self.find(".UserStatusLastUpdatedDateTime")[0]) {
                self.prepend(`${decodeURIComponent("%3Cspan%20class%3D%22UserStatusLastUpdatedDateTime%22%3E")}${ut.format("Y[/]MM[/]DD[ ]HH[:]mm[:]ss").replace(moment().format("Y[/]"), "")} | ${decodeURIComponent("%3C%2Fspan%3E")}`);
            }
            const now = moment();
            let year = now.year() - ut.year(),
                month = now.month() - ut.month(),
                day = now.date() - ut.date(),
                hour = now.hour() - ut.hour(),
                minute = now.minute() - ut.minute(),
                second = now.second() - ut.second();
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
                if (monthsHave31Days.includes(ut.month())) {
                    day += 31;
                } else if (ut.month() === 1) {
                    if (ut.year() % 4 === 0) {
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
                result += `0${month}月`;
            } else if (result !== "") {
                result += "0月";
            }
            if (day > 0) {
                result += `0${day}天`;
            } else if (result !== "") {
                result += "0天";
            }
            if (hour > 0) {
                result += `0${hour}小时`;
            } else if (result !== "") {
                result += "00小时";
            }
            if (minute > 0) {
                result += `0${minute}分`;
            } else if (result !== "") {
                result += "00分";
            }
            if (second > 0) {
                result += `0${second}秒`;
            } else if (result !== "") {
                result += "00秒";
            }
            self.find(".UserStatusLastUpdatedInterval").text(`${result.replace(/^0(?=\d)/, "").replace(/0(?=\d{2,})/g, "")}前`);
        });
    }, 1000);
}]);
