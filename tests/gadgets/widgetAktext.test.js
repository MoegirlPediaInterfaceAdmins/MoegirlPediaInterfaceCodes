import { readFile } from "node:fs/promises";
import { jQueryFactory } from "jquery/factory";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";

const widget = await readFile(new URL("../../widgets/zh/Aktext/script.js", import.meta.url), "utf8");

it("renders a story's text, choices, captions and Commons assets without interpreting plain text as markup", async () => {
    const { window } = new JSDOM('<pre class="akPre"></pre><div id="akmusic"></div><div id="aktags"></div>', { runScripts: "outside-only" });
    const { document } = window;
    try {
        document.querySelector("#akmusic").textContent = JSON.stringify({ theme: "Ak Theme" });
        document.querySelector("#aktags").textContent = JSON.stringify(["SKIP"]);
        document.querySelector(".akPre").textContent = [
            "作战剧情：小于号 < 与引号 “",
            '[name="阿米娅"] 博士：1 < 2 [注] & 3，{@nickname}',
            '[multiline(name="星极")] 谈到<i>星空</i><br>与日记。',
            '[Subtitle(text="第一幕，左右; 也是英文逗号, 与等号 =。", alignment="center")]',
            '[Sticker(text="这里是贴纸", alignment="justify")]',
            "[PopupDialog()] 注意！",
            '[Image(image="夜景 #2 & 街道")]',
            '[Background(image="bg_white")]',
            '[LargeBg(imagegroup="黎明/夜幕")]',
            '[Decision(options="先去码头;先寄信", values="1;2")]',
            '[Predicate(references="2")]',
            '[PlayMusic(key="$theme", loop="false", volume="0")]',
            "// 注释",
        ].join("\n");
        const $ = jQueryFactory(window);
        const animate = vi.spyOn($.fn, "animate");
        Object.assign(window, {
            $,
            mw: { config: { get: () => "甲 <乙> & 丙" } },
            hashwasm: { md5: () => "00112233445566778899aabbccddeeff" },
        });
        window.eval(widget);
        await window.RLQ[0][1]();

        const viewer = document.querySelector(".akViewer");
        expect(viewer.classList.contains("hidden")).toBe(true);
        document.querySelector(".akHeader").click();
        expect(viewer.classList.contains("hidden")).toBe(false);
        expect(document.querySelector(".akHeader").textContent).toBe("作战剧情：小于号 < 与引号 “");
        expect(viewer.querySelector(".akName").textContent).toBe("阿米娅");
        expect(viewer.querySelector(".akContent").textContent).toBe("博士：1 < 2 [注] & 3，甲 <乙> & 丙");
        expect(viewer.querySelector(".akContent i").textContent).toBe("星空");
        expect(viewer.querySelector(".akContent br")).not.toBeNull();
        const [subtitle, sticker] = viewer.querySelectorAll(".akNoflex");
        expect(subtitle.style.textAlign).toBe("center");
        expect(subtitle.textContent).toBe("第一幕，左右; 也是英文逗号, 与等号 =。");
        expect(sticker.style.textAlign).toBe("justify");
        const images = viewer.querySelectorAll("img.akImg");
        expect(images).toHaveLength(3);
        expect(images[0].alt).toBe("File:ak 夜景 #2 & 街道.png");
        const url = new URL(images[0].src);
        expect(url.origin).toBe("https://storage.moegirl.org.cn");
        expect(url.hash).toBe("");
        expect(decodeURIComponent(url.pathname)).toBe("/moegirl/commons/0/00/Ak_夜景_#2_&_街道.png");
        expect(viewer.querySelector(".akSolidColor").style.backgroundColor).toBe("rgb(255, 255, 255)");
        const option = viewer.querySelector("#akDecision-1-2");
        expect(option.textContent).toBe("先寄信");
        option.click();
        expect(animate).toHaveBeenCalledOnce();
        const audio = viewer.querySelector(".akMusic audio");
        expect(audio.querySelector("source").src).toContain("/Ak_Theme.mp3");
        expect(audio.loop).toBe(false);
        expect(audio.volume).toBe(0);
        expect(viewer.textContent).not.toContain("// 注释");
    } finally {
        window.close();
    }
});
