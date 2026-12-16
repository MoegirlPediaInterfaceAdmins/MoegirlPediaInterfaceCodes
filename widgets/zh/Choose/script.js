// <pre>
/**
   * MGPChoose 萌娘の选
   * 基于纯JavaScript的 {{#choose}} 扩展替代
   *
   * @author 机智的小鱼君
   * @author ChatGPT
   * @license CC BY-NC-SA
   */
"use strict"
;(() => {
    /** enum CSS 类名配置 */
    const CSS_CLASSNAME_MAP = {
        chooseWrapper: "mgp-choose",
        chooseInnerItem: "mgp-choose-option",
        choosePicked: "mgp-choose-picked",
        randomTitle: "mgp-random-title",
        copyResult: "mgp-choose-copy-result",
        reRollButton: "mgp-choose-reroll",
    };
    /** 默认最大权重上限，理论上可以设置为无上限，太大了有可能丢失精度 =w= */
    const DEFAULT_MAX_WEIGHT = Number.MAX_SAFE_INTEGER;

    /**
     * 加权随机选择类
     * @template T
     */
    class RandomPick {
        /**
       * @type {{value: T, weight: number}[]}
       * @private
       */
        items = [];
        /**
       * @type {number}
       * @private
       */
        totalWeight = 0;

        /**
       * @param {{value: T, weight: number}[]} items 待选择项列表
       * @param {number} maxWeight 最大权重上限
       */
        constructor(items, maxWeight = DEFAULT_MAX_WEIGHT) {
        // 规范化数据，过滤无效项
            this.items = items
                .map(({ value, weight }, index) => ({
                    id: index,
                    value,
                    weight: Number.isFinite(weight)
                        ? Math.max(0, Math.min(weight, maxWeight))
                        : 0,
                }))
                .filter((item) => item.value !== null && item.value !== undefined && item.weight > 0);
            this.totalWeight = this.items.reduce(
                (sum, item) => sum + item.weight,
                0,
            );
        }

        /**
       * 随机选择 n 个不重复的项
       * @param {number} count 选择数量
       * @returns {T[]} 选择结果
       */
        pick(count = 1) {
            const floorCount = Math.floor(count);
            const n = Math.min(Math.max(0, floorCount), this.items.length);
            const result = [];
            const pool = this.items.slice();
            let remainingWeight = this.totalWeight;
            for (let i = 0; i < n; i++) {
                if (remainingWeight <= 0) {
                    break;
                }
                const rnd = Math.random() * remainingWeight;
                let acc = 0;
                let selectedIndex = -1;
                for (let j = 0; j < pool.length; j++) {
                    acc += pool[j].weight;
                    if (rnd < acc) {
                        selectedIndex = j;
                        break;
                    }
                }
                if (selectedIndex < 0) {
                    break;
                }
                const [chosen] = pool.splice(selectedIndex, 1);
                result.push(chosen.value);
                remainingWeight -= chosen.weight;
            }
            return result;
        }

        static isChooseDefinitionContainer = (container) => container instanceof HTMLElement
            && container.classList.contains(CSS_CLASSNAME_MAP.chooseWrapper);

        /**
       * 从 HTML 容器中创建 RandomPick 实例
       * @param {HTMLElement} container HTML 容器元素
       * @returns {RandomPick|null} 新实例或 null
       */
        static initFromDefinitionContainer(container) {
            if (!RandomPick.isChooseDefinitionContainer(container)) {
                console.warn("Invalid container element:", container);
                return null;
            }
            /** @type {HTMLElement[]} */
            const items = Array.from(
                container.querySelectorAll(
                    `:scope > .${CSS_CLASSNAME_MAP.chooseInnerItem}`,
                ),
            );
            items.forEach((el) => {
                el.classList.remove(CSS_CLASSNAME_MAP.choosePicked);
            });
            const dataItems = items.map((el) => {
                // Determine weight: default 1, preserve explicit 0, invalid treated as 1
                const raw = el.getAttribute("data-weight");
                const parsed = raw === null ? null : parseInt(raw, 10);
                const weight = parsed === null ? 1 : Number.isNaN(parsed) ? 1 : parsed;
                return { value: el, weight };
            });
            return new this(dataItems);
        }
    }

    const handleCopyResult = (container, picked) => {
        if (
            !RandomPick.isChooseDefinitionContainer(container)
            || container.classList.contains(CSS_CLASSNAME_MAP.randomTitle)
        ) {
            console.warn("Invalid container element:", container);
            return;
        }
        const chooseId = container.dataset.chooseId;
        if (!chooseId) {
            return;
        }
        const toCopy = picked ?? Array.from(
            container.querySelectorAll(
                `:scope > .${CSS_CLASSNAME_MAP.chooseInnerItem}.${CSS_CLASSNAME_MAP.choosePicked}`,
            ),
        );
        const copyTargets = document.querySelectorAll(`.${CSS_CLASSNAME_MAP.copyResult}[data-choose-id]`);
        copyTargets.forEach((el) => {
            if (el.dataset.chooseId !== chooseId) {
                return;
            }
            el.classList.remove(CSS_CLASSNAME_MAP.chooseWrapper);
            el.innerHTML = "";
            toCopy.forEach((item) => {
                const clonedItem = item.cloneNode(true);
                el.appendChild(clonedItem);
            });
        });
    };

    /**
     * 处理普通选择容器
     * @param {HTMLElement} container 选择容器元素
     */
    const handleNormalChoose = (container) => {
        if (
            !RandomPick.isChooseDefinitionContainer(container)
            || container.classList.contains(CSS_CLASSNAME_MAP.randomTitle)
        ) {
            console.warn("Invalid container element:", container);
            return;
        }

        const controller = RandomPick.initFromDefinitionContainer(container);

        const count = parseInt(container.dataset.count, 10) || 1;
        const picked = controller.pick(count);
        picked.forEach((el) => el.classList.add(CSS_CLASSNAME_MAP.choosePicked));
        // 如果定义了 data-choose-id，则同步结果到具有相同 data-choose-result-id 的元素
        handleCopyResult(container, picked);
    };

    let randomTitleAlreadyHandled = false;
    /**
     * 处理随机标题
     * @param {HTMLElement} container 随机标题控制器
     */
    const handleRandomTitle = (container) => {
        if (randomTitleAlreadyHandled) {
            return console.warn("Random title already handled");
        }
        if (
            !RandomPick.isChooseDefinitionContainer(container)
            || !container.classList.contains(CSS_CLASSNAME_MAP.randomTitle)
        ) {
            console.warn("Invalid container element:", container);
            return;
        }

        const htmlTitleSuffix
            = document.title.split("-").pop().trim()
                || "萌娘百科_万物皆可萌的百科全书";
        const controller = RandomPick.initFromDefinitionContainer(container);

        const [picked] = controller.pick(1); // 随机标题总是只选择 1 个
        if (picked) {
            randomTitleAlreadyHandled = true;
            document.title = `${picked.textContent.trim()} - ${htmlTitleSuffix}`;
            const h1 = document.querySelector("h1#section_0, h1#firstHeading");
            if (h1) {
                h1.textContent = "";
                picked.childNodes.forEach((node) =>
                    h1.appendChild(node.cloneNode(true)));
            }
        }
    };

    /**
     * 监听重新选择按钮
     * @param {MouseEvent} event 点击事件
     */
    const listenClickReroll = (event) => {
        event.preventDefault();
        /** @type {HTMLElement} */
        const rerollButton = event.currentTarget;
        const chooseId = rerollButton.dataset.chooseId;
        if (!chooseId) {
            console.warn("No choose-id found for re-roll button:", rerollButton);
            return;
        }
        const targetContainer = Array.from(document.querySelectorAll(`.${CSS_CLASSNAME_MAP.chooseWrapper}[data-choose-id]`))
            .find((el) => el.dataset.chooseId === chooseId);
        if (targetContainer) {
            handleNormalChoose(targetContainer);
        } else {
            console.warn(
                `No choose container found for re-roll with ID: ${chooseId}`,
            );
        }
    };

    /**
     * 自动加载处理函数
     * 遍历所有选择容器，处理随机标题或普通选择
     */
    const autoload = () => {
        /** @type {NodeListOf<HTMLElement>} */
        const chooseWrappers = document.querySelectorAll(
            `.${CSS_CLASSNAME_MAP.chooseWrapper}`,
        );
        chooseWrappers.forEach((container) => {
            if (container.classList.contains(CSS_CLASSNAME_MAP.randomTitle)) {
                handleRandomTitle(container);
            } else {
                handleNormalChoose(container);
            }
        });

        const reRollButtons = document.querySelectorAll(
            `.${CSS_CLASSNAME_MAP.reRollButton}[data-choose-id]`,
        );
        reRollButtons.forEach((button) => {
            button.removeEventListener("click", listenClickReroll);
            button.addEventListener("click", listenClickReroll);
        });
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", autoload);
    } else {
        autoload();
    }
})();
