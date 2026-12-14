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
    const sanitizeCSSColorTarget = document.createElement("span");
    sanitizeCSSColorTarget.dataset.id = "sanitizeCSSColorTarget";
    document.head.append(sanitizeCSSColorTarget);
    const sanitizeCSSColor = (str) => {
        if (!str) {
            return false;
        }
        sanitizeCSSColorTarget.style.color = "";
        sanitizeCSSColorTarget.style.color = str;
        return sanitizeCSSColorTarget.style.color && getComputedStyle(sanitizeCSSColorTarget).color;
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
        const switcher = ele.querySelector(".ActivityBannerSwitcher");
        const left = ele.querySelector(".ActivityBannerArrow.left");
        const right = ele.querySelector(".ActivityBannerArrow.right");
        if (!imagesBox?.children.length || !switcher?.children.length || !left || !right) {
            continue;
        }
        const images = imagesBox.children;
        const switcherItems = switcher.children;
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
        const ms = Number(ele.dataset.scrollTime);
        const scrollTime = ms >= 100 && ms <= 2147483647 ? ms : 3000;
        const switcherColor = sanitizeCSSColor(switcher.dataset.circleColor);
        const switcherHover = sanitizeCSSColor(switcher.dataset.circleHover);
        let timer = null;
        let index = 0;
        const show = (next) => {
            index = (next + switcherItems.length) % switcherItems.length;
            imagesBox.style.left = `-${width * index}${unitW}`;
            addhover(index, switcherItems, switcherHover, uuid);
        };
        const start = () => {
            clearInterval(timer);
            timer = setInterval(() => {
                if (!ele.isConnected || !switcherItems.length) {
                    clearInterval(timer);
                    return;
                }
                show(index + 1);
            }, scrollTime);
        };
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
            switcherItems[i].addEventListener("click", () => show(i));
            if (switcherColor) {
                switcherItems[i].style.backgroundColor = switcherColor;
            }
        }
        ele.addEventListener("mouseleave", start);
        ele.addEventListener("mouseenter", () => clearInterval(timer));
        right.addEventListener("click", () => show(index + 1));
        left.addEventListener("click", () => show(index - 1));
        start();
        ele.classList.add("loaded");
    }
    sanitizeCSSColorTarget.remove();
}]);
