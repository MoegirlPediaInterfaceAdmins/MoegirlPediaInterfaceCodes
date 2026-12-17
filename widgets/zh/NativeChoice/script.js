"use strict";

(window.RLQ ||= []).push(["mediawiki.base", () => {
    if (!window.CSS?.supports("selector(:has(*))")) {
        return;
    }
    const rootSelector = ".native-choice";
    const optionSelector = ".native-choice-option";
    const panelSelector = ".native-choice-panel";
    const keyPattern = /^(?:0|[1-9]\d{0,5})-(?:0|[1-9]\d{0,5})$/;
    let serial = 0;

    const initialize = (root) => {
        if (root.classList.contains("native-choice-ready")) {
            return;
        }
        const withinRoot = (selector) => Array.from(root.querySelectorAll(selector))
            .filter((node) => node.closest(rootSelector) === root);
        const options = withinRoot(optionSelector);
        const panels = withinRoot(panelSelector);
        const entries = new Map();
        const firstInGroup = new Map();
        const defaultInGroup = new Map();
        if (options.length === 0) {
            return;
        }

        for (const option of options) {
            const { choiceKey, choiceDefault } = option.dataset;
            const caption = option.firstElementChild;
            if (!keyPattern.test(choiceKey) || entries.has(choiceKey) || !caption
                || option.children.length !== 1 || !caption.classList.contains("native-choice-caption")
                || !caption.textContent.trim() && !Array.from(caption.querySelectorAll("img[alt]")).some((img) => img.alt.trim())
                || choiceDefault !== undefined && choiceDefault !== "1") {
                return;
            }
            const [group] = choiceKey.split("-");
            if (!firstInGroup.has(group)) {
                firstInGroup.set(group, choiceKey);
            }
            if (choiceDefault === "1") {
                if (defaultInGroup.has(group)) {
                    return;
                }
                defaultInGroup.set(group, choiceKey);
            }
            entries.set(choiceKey, { option, caption, group, targets: [] });
        }
        for (const panel of panels) {
            const entry = entries.get(panel.dataset.choiceKey);
            if (!entry) {
                return;
            }
            entry.targets.push(panel);
        }

        let instance;
        do {
            serial += 1;
            instance = `native-choice-${serial}`;
        } while (document.querySelector(`[data-native-choice-instance="${instance}"]`)
            || document.querySelector(`[id^="${instance}-"], [name^="${instance}-"]`));

        const rules = [];
        let index = 0;
        for (const [choiceKey, { option, caption, group, targets }] of entries) {
            index += 1;
            const token = `${instance}-${index}`;
            const input = document.createElement("input");
            input.id = `${token}-radio`;
            input.className = "native-choice-radio";
            input.type = "radio";
            input.name = `${instance}-group-${group}`;
            caption.id ||= `${token}-caption`;
            input.setAttribute("aria-labelledby", caption.id);
            input.autocomplete = "off";
            input.defaultChecked = choiceKey === (defaultInGroup.get(group) ?? firstInGroup.get(group));
            option.prepend(input);
            option.classList.add("native-choice-ready-option");
            for (const target of targets) {
                target.dataset.nativeChoiceTarget = token;
            }
            if (targets.length > 0) {
                const scope = `[data-native-choice-instance="${instance}"]`;
                const panel = `[data-native-choice-target="${token}"]`;
                // 选择器只使用内部生成的整数标识，不插入模板的文字或参数。
                rules.push(`${scope}:not(:has(#${input.id}:checked)) ${panel}{display:none}`);
            }
        }
        if (rules.length > 0) {
            const style = document.createElement("style");
            style.textContent = rules.join("\n");
            root.append(style);
        }
        root.dataset.nativeChoiceInstance = instance;
        root.classList.add("native-choice-ready");
    };

    mw.hook("wikipage.content").add(($content) => {
        for (const content of $content) {
            if (content.matches?.(rootSelector)) {
                initialize(content);
            }
            content.querySelectorAll?.(rootSelector).forEach(initialize);
        }
    });
}]);
