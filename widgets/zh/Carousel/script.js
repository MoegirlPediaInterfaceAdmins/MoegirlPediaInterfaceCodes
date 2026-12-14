"use strict";
window.RLQ ||= [];
window.RLQ.push([["jquery", "mediawiki.util"], () => {
    const addhover = (circleindex, circle, switcherHover, uuid) => {
        for (let i = 0; i < circle.length; i++) {
            circle[i].className = "ActivityBannerSwitcherItem";
        }
        if (switcherHover) {
            circle[circleindex].className = `ActivityBannerHoverableNew${uuid} ActivityBannerSwitcherItem`;
        } else {
            circle[circleindex].className = "ActivityBannerHoverable ActivityBannerSwitcherItem";
        }
    };
    const timestart = (m, n, inbox, width, unitW, circle, switcherHover, uuid, scrollTime) => {
        let i = m || 0;
        return setInterval(() => {
            inbox.style.left = `-${width * i}${unitW}`;
            addhover(i, circle, switcherHover, uuid);
            if (i === n - 1) {
                i = 0;
            } else {
                i++;
            }
        }, scrollTime || 3000);
    };
    const sanitizeCSSColorTarget = document.createElement("span");
    sanitizeCSSColorTarget.dataset.id = "sanitizeCSSColorTarget";
    document.head.append(sanitizeCSSColorTarget);
    const sanitizeCSSColor = (str) => {
        if (!str) {
            return false;
        }
        sanitizeCSSColorTarget.style.color = str;
        return getComputedStyle(sanitizeCSSColorTarget).color;
    };
    /**
     * @param {string} str
     * @returns { HTMLElement[] }
     */
    const querySelectorAll = (str) => [...document.querySelectorAll(str)];
    for (const ele of querySelectorAll(".ActivityBannerContainer")) {
        const uuid = crypto.randomUUID();
        /**
         * @type { HTMLElement }
         */
        const imagesBox = ele.querySelector(".ActivityBannerImages");
        const images = imagesBox.children;
        const switcher = ele.querySelector(".ActivityBannerSwitcher");
        const switcherItems = switcher.children;
        const left = ele.querySelector(".ActivityBannerArrow.left");
        const right = ele.querySelector(".ActivityBannerArrow.right");
        const computedStyle = getComputedStyle(ele, null);
        const width = parseInt(computedStyle.width);
        const height = parseInt(computedStyle.height);
        const unitW = computedStyle.width.replace(
            /[^a-zA-Z]/g,
            "",
        );
        const unitH = computedStyle.height.replace(
            /[^a-zA-Z]/g,
            "",
        );
        const scrollTime = ele.dataset.scrollTime;
        const switcherColor = sanitizeCSSColor(switcher.dataset.circleColor);
        const switcherHover = sanitizeCSSColor(switcher.dataset.circleHover);
        let timer = null;
        let index = 0;
        if (switcherHover) {
            switcherItems[0].className = `ActivityBannerHoverableNew${uuid} ActivityBannerSwitcherItem`;
            mw.util.addCSS(`.ActivityBannerHoverableNew${uuid}{
                background-color:${switcherHover}!important;
            }`);
        }
        for (let x = 0; x < images.length; x++) {
            images[x].style.width = `${width}${unitW}`;
            images[x].style.height = `${height}${unitH}`;
        }
        for (let i = 0; i < switcherItems.length; i++) {
            switcherItems[i].addEventListener("click", () => {
                imagesBox.style.left = `-${width * i}${unitW}`;
                addhover(i, switcherItems, switcherHover, uuid);
            });
            if (switcherColor) {
                switcherItems[i].style.backgroundColor = switcherColor;
            }
        }
        ele.addEventListener("mouseleave", () => {
            for (let j = 0; j < switcherItems.length; j++) {
                if (
                    switcherItems[j].className === "ActivityBannerHoverable ActivityBannerSwitcherItem"
                    || switcherItems[j].className === `ActivityBannerHoverableNew${uuid} ActivityBannerSwitcherItem`
                ) {
                    index = j;
                    timer = timestart(j, switcherItems.length, imagesBox, width, unitW, switcherItems, switcherHover, uuid, scrollTime);
                }
            }
        });
        ele.addEventListener("mouseenter", () => {
            for (let j = 0; j < switcherItems.length; j++) {
                if (
                    switcherItems[j].className === "ActivityBannerHoverable ActivityBannerSwitcherItem"
                    || switcherItems[j].className === `ActivityBannerHoverableNew${uuid} ActivityBannerSwitcherItem`
                ) {
                    index = j;
                }
            }
            clearInterval(timer);
        });
        right.addEventListener("click", () => {
            if (index === switcherItems.length - 1) {
                addhover(0, switcherItems, switcherHover, uuid);
                imagesBox.style.left = `0${unitW}`;
                index = 0;
            } else {
                addhover(index + 1, switcherItems, switcherHover, uuid);
                imagesBox.style.left = `-${width * (index + 1)}${unitW}`;
                index++;
            }
        });
        left.addEventListener("click", () => {
            if (index === 0) {
                addhover(switcherItems.length - 1, switcherItems, switcherHover, uuid);
                imagesBox.style.left = `-${width * (switcherItems.length - 1)}${unitW}`;
                index = switcherItems.length - 1;
            } else {
                addhover(index - 1, switcherItems, switcherHover, uuid);
                imagesBox.style.left = `-${width * (index - 1)}${unitW}`;
                index--;
            }
        });
        timer = timestart(false, switcherItems.length, imagesBox, width, unitW, switcherItems, switcherHover, uuid, scrollTime);
        ele.classList.add("loaded");
    }
}]);
