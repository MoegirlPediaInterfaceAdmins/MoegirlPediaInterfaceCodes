"use strict";
window.RLQ ||= [];
window.RLQ.push(["jquery", () => {
    class SeedRandom {
        constructor(seed = null) {
            this.width = 256, this.chunks = 6, this.digits = 52, this.startdenom = this.width ** this.chunks, this.significance = 2 ** this.digits, this.overflow = this.significance * 2, this.mask = this.width - 1, this.pool = [], this.i = 0, this.j = 0, this.s = [];
            const key = [];
            this._mixkey(this._flatten(seed === null ? this._autoseed() : seed, 3), key);
            while (this.i < this.width) {
                this.s[this.i] = this.i++;
            }
            for (this.i = 0; this.i < this.width; this.i++) {
                const t = this.s[this.i];
                this.s[this.i] = this.s[this.j = this.mask & this.j + key[this.i % key.length] + t];
                this.s[this.j] = t;
            }
            this._gen(this.width);
            this._mixkey(Math.random(), this.pool);
        }
        next() {
            let n = this._gen(this.chunks), d = this.startdenom, x = 0;
            while (n < this.significance) {
                n = (n + x) * this.width;
                d *= this.width;
                x = this._gen(1);
            }
            while (n >= this.overflow) {
                n /= 2;
                d /= 2;
                x >>>= 1;
            }
            return (n + x) / d;
        }
        _gen(_count) {
            let t, r = 0, count = _count;
            while (count--) {
                t = this.s[this.i = this.mask & this.i + 1];
                r = r * this.width + this.s[this.mask & (this.s[this.i] = this.s[this.j = this.mask & this.j + t]) + (this.s[this.j] = t)];
            }
            return r;
        }
        _flatten(obj, depth) {
            const result = [], typ = typeof obj;
            let prop;
            if (depth && typ === "object") {
                for (prop in obj) {
                    try {
                        result.push(this._flatten(obj[prop], depth - 1));
                    } catch { /* Ignore unreadable properties. */ }
                }
            }
            return result.length ? result : typ === "string" ? obj : `${obj}\0`;
        }
        _mixkey(seed, key) {
            const stringseed = `${seed}`;
            let smear, j = 0;
            while (j < stringseed.length) {
                key[this.mask & j] = this.mask & (smear ^= key[this.mask & j] * 19) + stringseed.charCodeAt(j++);
            }
            return this._tostring(key);
        }
        _autoseed() {
            try {
                const out = new Uint8Array(this.width);
                (globalThis.crypto || globalThis.msCrypto).getRandomValues(out);
                return this._tostring(out);
            } catch {
                const browser = globalThis.navigator, plugins = browser && browser.plugins;
                return [+new Date(), globalThis, plugins, globalThis.screen, this._tostring(this.pool)];
            }
        }
        _tostring = (a) => Reflect.apply(String.fromCharCode, 0, a);
    }
    $(() => {
        if (mw.config.get("wgArticleId") !== 29745 && !mw.config.get("wgPageName").startsWith("Template:首页/")) {
            return;
        }
        const today = `${Math.floor(new Date().getTime() / 86400000)}`;
        const body = $("body");
        $(".no-red-link a.new").each((_, ele) => {
            $(ele).parent().remove();
        });
        $(".mp-random").each((_, ele) => {
            const { length } = ele.dataset;
            const nodes = $(ele).children().hide();
            const seedRandom = new SeedRandom(today);
            const arr = Array.from({ length: nodes.length }, (_, i) => [i, seedRandom.next()]);
            arr.sort(([, a], [, b]) => a - b);
            for (let i = 0; i < length && i < arr.length; i++) {
                nodes.eq(arr[i][0]).show();
            }
        });
        $(".need-comma").removeClass("need-comma").find("a:visible").after("、");
        $(".decoration-underlink a").each((_, ele) => {
            if ($(ele.nextSibling).is("a")) {
                $(ele).css("margin-right", 0);
            }
        });
        if (!mw.config.get("wgUserGroups").includes("sysop")) {
            $("#ca-talk, #ca-edit, #ca-viewsource, #Wikiplus-Edit-TopBtn, #ca-history, #ca-move, #catlinks, #p-cactions").remove();
        } else {
            const toggleBotton = $(decodeURIComponent("%3Ca%20href%3D%22javascript%3Avoid(0)%3B%22%3E%3C%2Fa%3E"));
            const current = $(decodeURIComponent("%3Cspan%2F%3E"));
            const menu = $(decodeURIComponent("%3Cdiv%20class%3D%22vectorMenu%22%3E%3Ch3%3E%3C%2Fh3%3E%3Cdiv%20class%3D%22menu%22%3E%3Cul%3E%3Cli%3E%3C%2Fli%3E%3C%2Ful%3E%3C%2Fdiv%3E%3C%2Fdiv%3E"));
            menu.find("li").append(toggleBotton);
            menu.find("h3").append(current);
            $("#left-navigation").append(menu);
            toggleBotton.on("click", () => {
                body.toggleClass("is-sysop");
                current.text(`当前：${body.is(".is-sysop") ? "管理员" : "普通用户"}视角`);
                toggleBotton.text(`切换到${body.is(".is-sysop") ? "普通用户" : "管理员"}视角`);
            }).click();
        }
    });
}]);
