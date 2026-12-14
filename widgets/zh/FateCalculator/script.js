"use strict";
(window.RLQ ||= []).push([["mediawiki.base", "oojs-ui-core", "jquery"], () => {
    const statics = ["strength", "endurance", "agility", "mana", "luck"];
    const essAll = [0.97, 0.9725, 0.98, 0.9825, 0.985, 0.99, 0.9925, 0.995, 1, 1.005, 1.01, 1.015, 1.02, 1.025, 1.03, 1.04];
    const essMag = [1, 0.975, 0.9, 0.875, 0.85, 0.8, 0.775, 0.75, 0.7, 0.675, 0.65, 0.625, 0.6, 0.575, 0.55, 0.5];
    const classHp = [1.01, 0.98, 1.02, 0.96, 0.98, 0.95, 0.9, 1, 0.88, 1.05, 0.95, 1, 1.01, 0.97, 0.95];
    const classAtk = [1.01, 1.02, 0.98, 0.97, 0.94, 0.96, 1.03, 0.95, 1.05, 0.94, 1.02, 1, 0.99, 1.03, 1.02];
    const essDrop = [10, 8, 12, 9, 11, 25, 5, 10, 6, 15, 10, 15, 10, 10, 20];
    const essTake = [100, 150, 90, 200, 50, 100, 10, 100, 30, 50, 100, 150, 100, 150, 100];
    const essKill = [35, 45, 40, 50, 60, 55, 65, 35, 10, 1, 50, 10, 35, 1, 30];
    const levelModifier = [64, 59, 64, 69, 79, 89];
    const hpOri = [1600, 1500, 1600, 1800, 2000, 2200];
    const atkOri = [1100, 1000, 1100, 1300, 1500, 1700];
    const hpMax = [8500, 7500, 8500, 10000, 12500, 15000];
    const atkMax = [6200, 5500, 6200, 7000, 9000, 11000];
    const verifyData = Object.create(null);
    const comboData = Object.create(null);
    $(".fcNeedSelect").each((_, ele) => {
        const self = $(ele);
        const i = ele.dataset.id;
        let kv;
        try {
            kv = JSON.parse(ele.dataset.kv);
        } catch {
            return;
        }
        if (!i || !Array.isArray(kv) || !kv.every((entry) => Array.isArray(entry) && entry.length >= 2
            && ["number", "string"].includes(typeof entry[0]) && ["number", "string"].includes(typeof entry[1]))) {
            return;
        }
        verifyData[i] = [];
        const type = self.parent().prev().text();
        const needCombo = ele.dataset.needCombo === "true";
        const select = needCombo
            ? new OO.ui.ComboBoxInputWidget({
                options: kv.map(([_, label]) => new OO.ui.MenuOptionWidget({
                    data: label,
                    label,
                })),
                menu: {
                    filterFromInput: true,
                    hideWhenOutOfView: true,
                },
                placeholder: `请选择${type}`,
            })
            : new OO.ui.DropdownWidget({
                label: `请选择${type}`,
                menu: {
                    items: kv.map(([data, label]) => new OO.ui.MenuOptionWidget({
                        data,
                        label,
                    })),
                },
            });
        self.data({ select, type }).empty().append(select.$element);
        if (needCombo) {
            comboData[i] = Object.create(null);
            select.$element.find(".oo-ui-comboBoxInputWidget-dropdownButton")[0]?.addEventListener("click", (e) => {
                if (!select.getMenu().isVisible()) {
                    select.getInput().setValue("");
                    select.getMenu().toggle(true);
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                }
            }, {
                capture: true,
            });
        }
        kv.forEach(([data, label]) => {
            verifyData[i].push(data);
            if (needCombo) {
                comboData[i][label] = data;
            }
        });
    });
    const buttonIcon = new OO.ui.ButtonWidget({
        label: "开始计算",
        title: "开始计算",
    });
    $("#fc").append(buttonIcon.$element);
    const fcError = $("#fcError").hide();
    let errorTimer;
    buttonIcon.on("click", () => {
        const preparedData = Object.create(null);
        const errorDetected = {
            "null": [],
            unexpected: [],
        };
        $(".fcRoot .fcNeedSelect").each((_, e) => {
            const selected = $(e).data("select")?.getMenu?.().getSelectedItem();
            if (!selected) {
                errorDetected.null.push($(e).data("type") || $(e).parent().prev().text());
            } else {
                const i = e.dataset.id;
                const _data = selected.getData();
                const data = e.dataset.needCombo === "true" ? comboData[i][_data] : _data;
                if (!verifyData[e.dataset.id].includes(data)) {
                    errorDetected.unexpected.push($(e).data("type"));
                } else {
                    preparedData[i] = data;
                }
            }
        });
        let t = "";
        if (errorDetected.null.length > 0) {
            t += `请选择${errorDetected.null.join("、")}的值！`;
        }
        if (errorDetected.unexpected.length > 0) {
            t += `${errorDetected.unexpected.join("、")}的值不正确！`;
        }
        if (t.length > 0) {
            clearTimeout(errorTimer);
            fcError.stop(true, true).text(t).slideDown();
            errorTimer = setTimeout(() => fcError.slideUp(), 7130);
            return;
        }
        const starOri = +preparedData.star;
        const classOri = +preparedData.class;
        const attackWantOri = +preparedData.attack_want;
        const board = statics.map((stat) => +preparedData[stat]);
        const hp = classHp[classOri] * (2 - attackWantOri) * essAll[board[1]];
        const baseHP = hpOri[starOri] * hp;
        const maxHP = hpMax[starOri] * hp;
        $("#result_hp_ess").text(Math.floor(baseHP));
        $("#result_hp_max").text(Math.floor(maxHP));
        $("#result_hp_lv90").text(Math.floor((maxHP - baseHP) / levelModifier[starOri] * 89 + baseHP));
        let attack = classAtk[classOri] * attackWantOri;
        if (+preparedData.attack_type === 0) {
            const physicalAttackModifier = (essAll[board[2]] + essAll[board[3]]) / 2;
            attack *= essAll[board[0]] * physicalAttackModifier * (1 - (essAll[board[0]] - 1) * (physicalAttackModifier - 1));
        } else {
            attack *= essAll[board[3]];
        }
        const baseATK = atkOri[starOri] * attack;
        const maxATK = atkMax[starOri] * attack;
        $("#result_atk_ess").text(Math.floor(baseATK));
        $("#result_atk_max").text(Math.floor(maxATK));
        $("#result_atk_lv90").text(Math.floor((maxATK - baseATK) / levelModifier[starOri] * 89 + baseATK));
        $("#result_star_create").text(`${Math.floor(essDrop[classOri] * 10 * essAll[board[2]]) / 10}%`);
        $("#result_killed").text(`${Math.floor(essKill[classOri] * 10 * essMag[board[3]]) / 10}%`);
        $("#result_star_get").text(Math.floor(essTake[classOri] * (essAll[board[4]] + 0.00001)));
    });
}]);
