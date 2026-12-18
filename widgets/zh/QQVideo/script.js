"use strict";
(window.RLQ ||= []).push(["jquery", () => $(() => {
    const observer = new IntersectionObserver((entries) => {
        [...entries].forEach((entry) => {
            /**
             * @type {HTMLDivElement}
             */
            const ele = entry.target;
            if (ele.classList.contains("done")) {
                observer.unobserve(ele);
            } else if (entry.isIntersecting) {
                ele.classList.add("done");
                observer.unobserve(ele);
                if (!ele.dataset.id) {
                    ele.classList.add("error");
                    ele.innerText = "Template:QQVideo: id 未设置！";
                    return;
                }
                const iframe = $(`<${"iframe"}>`);
                iframe.attr({
                    src: `https://v.qq.com/txp/iframe/player.html?vid=${encodeURIComponent(ele.dataset.id)}`,
                    allowFullScreen: "true",
                });
                iframe.css("border", "none");
                if (ele.dataset.width) {
                    if (/^[1-9]\d*$/.test(ele.dataset.width)) {
                        iframe.width(ele.dataset.width);
                    } else {
                        iframe.css("width", ele.dataset.width);
                    }
                } else {
                    iframe.css("width", 480);
                }
                if (ele.dataset.height) {
                    if (/^[1-9]\d*$/.test(ele.dataset.height)) {
                        iframe.height(ele.dataset.height);
                    } else {
                        iframe.css("height", ele.dataset.height);
                    }
                } else {
                    iframe.css("height", 400);
                }
                iframe.appendTo(ele);
            }
        });
    }, {
        root: document,
        rootMargin: "0px",
        threshold: 0,
    });
    for (const ele of document.querySelectorAll(".qqVideo")) {
        observer.observe(ele);
    }
})]);
