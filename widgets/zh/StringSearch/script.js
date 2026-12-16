"use strict";

window.RLQ ||= [];
const initializeStringSearch = () => {
    const { body } = document;
    if (!body) {
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", initializeStringSearch, { once: true });
        }
        return;
    }
    const counterSelector = ".stringSearch";
    const maxSearchLength = 512;
    const maxTextLength = 1_000_000;
    // MediaWiki 页面提供的正则只在 Worker 中运行，超时后中止该次运行。
    const workerSource = String.raw`
        self.onmessage = ({ data: { search, texts } }) => {
            try {
                const match = /^\/(.+)\/([gimuy]*)$/i.exec(search);
                const flags = match ? match[2].toLowerCase() : "";
                const regexp = new RegExp(match ? match[1] : search, flags.includes("g") ? flags : flags + "g");
                self.postMessage(texts.reduce((count, text) => count + (text.match(regexp)?.length ?? 0), 0));
            } catch {
                self.postMessage(null);
            }
        };
        self.postMessage("ready");
    `;
    const blockedPatterns = new Set();
    let dirty = true;
    let running = false;
    const outputs = new WeakMap();
    const setOutput = (counter, value) => {
        let output = outputs.get(counter);
        if (output?.parentNode !== counter) {
            output = [...counter.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.data.trim() === "--") ?? document.createTextNode("");
            outputs.set(counter, output);
            if (!output.parentNode) {
                counter.prepend(output);
            }
        }
        if (output.data !== value) {
            output.data = value;
        }
    };
    const observer = new MutationObserver((records) => {
        if (records.some(({ type, target, addedNodes, removedNodes }) => {
            if (type === "characterData") {
                return outputs.get(target.parentNode) !== target;
            }
            return type !== "childList" || removedNodes.length !== 0
                || addedNodes.length !== 1 || outputs.get(target) !== addedNodes[0];
        })) {
            dirty = true;
        }
    });
    observer.observe(body, { attributes: true, characterData: true, childList: true, subtree: true });

    const run = async () => {
        if (!dirty || running) {
            return;
        }
        dirty = false;
        running = true;
        const textsBySelector = new Map();
        let worker;
        let workerUrl;
        let workerUnavailable = false;
        const count = (search, texts) => new Promise((resolve) => {
            // 普通词语不需要正则，也不依赖站点 CSP 允许 Blob Worker。
            if (!/[.*+?^${}()|[\]/\\]/.test(search)) {
                resolve(texts.reduce((total, text) => total + text.split(search).length - 1, 0));
                return;
            }
            const starting = !worker;
            if (workerUnavailable) {
                resolve(null);
                return;
            }
            try {
                workerUrl ??= URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
                worker ??= new Worker(workerUrl);
            } catch {
                workerUnavailable = true;
                resolve(null);
                return;
            }
            let timer;
            const finish = (value, stopWorker = false) => {
                clearTimeout(timer);
                if (stopWorker) {
                    worker.terminate();
                    worker = undefined;
                }
                resolve(value);
            };
            const send = () => {
                clearTimeout(timer);
                worker.onmessage = ({ data }) => finish(data);
                timer = setTimeout(() => {
                    blockedPatterns.add(search);
                    finish(null, true);
                }, 300);
                try {
                    worker.postMessage({ search, texts });
                } catch {
                    finish(null, true);
                }
            };
            worker.onerror = (event) => {
                event.preventDefault();
                workerUnavailable = true;
                finish(null, true);
            };
            if (starting) {
                timer = setTimeout(() => {
                    workerUnavailable = true;
                    finish(null, true);
                }, 3000);
                worker.onmessage = ({ data }) => {
                    if (data === "ready") {
                        send();
                    }
                };
            } else {
                send();
            }
        });

        try {
            const counters = [...document.querySelectorAll(counterSelector)];
            for (const counter of counters) {
                const { selector, search } = counter.dataset;
                if (!selector || !search || search.length > maxSearchLength || blockedPatterns.has(search)) {
                    setOutput(counter, " -- ");
                    continue;
                }
                if (!textsBySelector.has(selector)) {
                    let length = 0;
                    const texts = [];
                    try {
                        const targets = selector === "body" ? [body] : body.querySelectorAll(selector);
                        for (const { innerText } of targets) {
                            if (innerText === undefined) {
                                continue;
                            }
                            length += innerText.length;
                            if (length > maxTextLength) {
                                break;
                            }
                            texts.push(innerText);
                        }
                    } catch {
                        length = Infinity;
                    }
                    textsBySelector.set(selector, length > maxTextLength ? null : texts);
                }
                const texts = textsBySelector.get(selector);
                const total = texts ? await count(search, texts) : null;
                if (counter.isConnected && counter.dataset.selector === selector && counter.dataset.search === search) {
                    setOutput(counter, total === null ? " -- " : String(total));
                }
            }
        } finally {
            worker?.terminate();
            if (workerUrl) {
                URL.revokeObjectURL(workerUrl);
            }
            running = false;
        }
    };
    void run();
    setInterval(run, 1000);
};
window.RLQ.push(initializeStringSearch);
