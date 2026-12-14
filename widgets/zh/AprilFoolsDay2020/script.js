"use strict";
(window.RLQ ||= []).push([[
    "jquery",
    "mediawiki.base",
], async () => {
    if ((mw.config.get("wgCurRevisionId") || -1) !== mw.config.get("wgRevisionId")
        || (mw.config.get("wgCurRevisionId") || -1) !== mw.config.get("wgDiffOldId", mw.config.get("wgCurRevisionId"))
        || ![29745, 382078].includes(mw.config.get("wgArticleId"))) {
        return;
    }
    const isMainpage = mw.config.get("wgArticleId") === 29745;
    const now = new Date();
    now.setTime(now.getTime() - now.getTimezoneOffset() * 60000);
    if (isMainpage && !now.toISOString().startsWith("2020-04-01T")) {
        return;
    }
    const isMobile = mw.config.get("skin") === "MoeMobileSkin";
    if (location.href.includes("riseWithMe=1")) {
        return;
    }
    await $.ready;
    const stat = {
        activeUserNumber: $(isMainpage ? "#mainpage-a > div.mainpage-box > div.mainpage-1stcontent > p:nth-child(1) > a:nth-child(1)" : "#activeUserNumber").text(),
        articleNumber: $(isMainpage ? "#mainpage-a > div.mainpage-box > div.mainpage-1stcontent > p:nth-child(1) > a:nth-child(2)" : "#articleNumber").text(),
    };
    const style = document.createElement("style");
    style.id = "AprilFoolsDay2020_CSS";
    style.textContent = "/* WIDGET:JS-CSS */";
    document.head.append(style);
    if (!isMainpage) {
        mw.loader.load(`https://zh.moegirl.org.cn/load.php?debug=false&lang=zh-cn&modules=mediawiki.page.gallery.styles&only=styles&skin=${mw.config.get("skin")}`, "text/css");
    }
    const self = $(isMainpage ? "#mf-centercontainer" : "#mw-content-text");
    self.html("<" + "center><" + "big>加载中……<" + "/big><" + "/center>");
    const map = {
        text: {
            "#n-mainpage-description > a": ["回到现实"],
            "#n-randompage > a": ["随机探索"],
            "#n-recentchanges > a": ["最近旅程"],
            "#n-log > a": ["飞安日志"],
            "#n-newfiles > a": ["飞行印象"],
            "#n-讨论版 > a": ["客户交流"],
            "#n-提问求助区 > a": ["客服中心"],

            "#n-help > a": ["订票指南"],
            "#n-沙盒 > a": ["模拟航程"],
            "#n-Wiki入门 > a": ["新用户指引"],
            "#n-萌百编辑教程 > a": ["网上办理登机"],
            "#n-编辑规范 > a": ["购票须知"],
            "#n-创建新条目 > a": ["规划行程"],
            "#n-请求创建条目 > a": ["时刻表"],

            "#t-whatlinkshere > a": ["相关线路"],
            "#t-recentchangeslinked > a": ["线路变更记录"],
            "#t-upload > a": ["上传飞行印象"],
            "#t-specialpages > a": ["订单管理"],
            "#t-info > a": ["线路信息"],

            "#pt-mytalk > a": ["我的留言板"],
            "#pt-preferences > a": ["我的仪表板"],
            "#pt-watchlist > a": ["管理我的订位"],
            "#pt-mycontris > a": ["我的旅程"],

            "#firstHeading": ["萌娘航空公司竭诚为您服务"],
            "#footer-moegirl > ul:nth-child(1) > h4": ["关注萌娘航空公司"],
            "#footer-places-about > a": ["关于萌娘航空公司"],
            "#footer-moegirl > span": ["萌娘航空公司®是注册商标。"],
        },
        attr: {
            "#n-mainpage-description > a": ["href", "https://zh.moegirl.org.cn/Mainpage?riseWithMe=1"],
            "#p-logo > a": ["href", "https://zh.moegirl.org.cn/Mainpage?riseWithMe=1"],
            "#searchInput": ["placeholder", "探索……"],
        },
        show: {
            "#firstHeading": [],
        },
        hide: {
            "#siteNotice": [],
            "#footer-info-lastmod": [],
            "#n-ListDuplicatedFiles": [],
            "#p-分类索引, #p-原创索引": [],
            "#t-permalink": [],
            "#footer-moegirl > ul:nth-child(2), #footer-moegirl > ul:nth-child(3)": [],
            "#left-navigation, #right-navigation > :not(#p-search)": [],
            "#footer-moegirl > ul:nth-child(1) > li:nth-child(3)": [],
            "#firstHeading, #siteSub, #contentSub": [],
        },
        css: {
            "#footer-moegirl > ul:nth-child(1)": ["width", "150px"],
            "#p-logo": [{
                background: "url(https://storage.moegirl.org.cn/moegirl/commons/9/92/%E5%85%A8%E8%90%8C%E5%A8%98%E7%A9%BA%E8%BE%93AirMoegirl.png) no-repeat top left #f6f6f6",
                "margin-top": "1em",
            }],
            body: ["background", "#f6f6f6"],
            "#footer-info-copyright": ["min-height", "165px"],
        },
        addClass: {
            body: ["AprilFoolsDay2020"],
        },
        height: {
            "#p-logo": [234],
        },
    };
    Object.keys(map).forEach((method) => {
        Object.keys(map[method]).forEach((selector) => {
            $(selector)[method](...map[method][selector]);
        });
    });
    const copy = $('body > div[style="position: absolute; left: -99999px; z-index: -99999;"]');
    if (copy[0]) {
        copy.html(copy.html().replace("萌娘百科", "萌娘航空公司"));
    }
    await mw.loader.using(["oojs-ui", "ext.gadget.libOOUIDialog"]);
    const SYMBOL_UNDEFINED = "SYMBOL_UNDEFINED";
    const from = ["请选择出发地", "广州白云(ZGGG)", "深圳宝安(ZHSZ)", "香港赤𫚭角(VHHH)", "上海浦东(ZSPD)", "北京大兴(ZBAD)", "西安咸阳(ZLXY)", "高雄小港(RCKH)", "波士顿洛根(KBOS)"];
    const to = {
        莱丁谢夫特里希: [{
            label: "莱顿市",
            data: "紫罗兰永恒花园",
        }],
        日本: [{
            label: "第三新东京市",
            data: "新世纪福音战士#新·EVA剧场版：|┃",
        }, {
            label: "学园都市",
            data: "某科学的超电磁炮",
        }, {
            label: "御一夜市",
            data: "爱上火车",
        }, {
            label: "冬木市",
            data: "Fate系列",
        }, {
            label: "神滨市",
            data: "魔法纪录 魔法少女小圆外传",
        }, {
            label: "音羽市",
            data: "ef系列",
        }, {
            label: "七重岛",
            data: "龙娘七七七埋藏的宝藏",
        }, {
            label: "木造房屋与石板路的小镇",
            data: "请问您今天要来点兔子吗",
        }],
        美国: [{
            label: "洛圣都市",
            data: "GTA5",
        }],
        阿尔比恩王国: [{
            label: "伦敦",
            data: "Princess Principal",
        }],
        圣格诺利亚共和国: [{
            label: "第八十六统治区",
            data: "86 -不存在的战区-",
        }],
        图布亚共和国: [{
            label: "格拉德吉尔德",
            data: "Little Busters!",
        }],
        浮游大陆群: [{
            label: "68号岛",
            data: "末日时在做什么？有没有空？可以来拯救吗？",
        }],
        艾欧泽亚: [{
            label: "利姆萨·罗敏萨",
            data: "最终幻想14",
        }, {
            label: "格里达尼亚",
            data: "最终幻想14",
        }, {
            label: "乌尔达哈",
            data: "最终幻想14",
        }, {
            label: "伊修加德",
            data: "最终幻想14",
        }, {
            label: "黄金港",
            data: "最终幻想14",
        }],
        诺弗兰特: [{
            label: "水晶都",
            data: "最终幻想14",
        }, {
            label: "游末邦",
            data: "最终幻想14",
        }],
        其他地区: [{
            label: "纽希拉镇",
            data: "狼与香辛料",
        }, {
            label: "幻想乡（人间之里）",
            data: "东方Project",
        }, {
            label: "日之出港",
            data: "兽娘动物园#电视动画（第1期）",
        }, {
            label: "治愈花园",
            data: "Healin' Good♥光之美少女",
        }, {
            label: "阿斯特雷亚大陆",
            data: "公主连结Re:Dive",
        }, {
            label: "伊甸级·空中花园",
            data: "战双帕弥什",
        }, {
            label: "蒙达鲁克硫斯伯古比奇巴勒城",
            data: "达拉崩吧",
        }, {
            label: "CITY no.109",
            data: "As109",
        }, {
            label: "唐辛子星",
            data: "神乐七奈",
        }],
    };
    const neswList = [{
        title: "友商友商，我们先开一枪",
        text: "——安娜，2020 年 4 月 1 日凌晨 4 点于洛杉矶\n2020 年 2 月 30 日，寒霜航空公司运营的由脉岛公司生产的 DC-82 百年孤独纪念版执飞的 AKB2200 次航班，由于机长布瑞吉·赤肯过于疲惫不幸于美东时间上午 11 点 45 分 14 秒在洛圣都国际机场跑道坠毁，机上包括 48 名乘务人员在内共 4396 人全部遇难。\n事发后，萌娘运输安全委员会（Moegirl Transportation Safety Board，以下简称 MTSB）立即派出由巴斯克·弗洛斯莫尔为组长的调查组赶赴洛圣都展开调查。\n经查，事故是由两方面原因造成的。一方面当地开展了由空壳公司资助，国际自然基金会主办，昨晚圆车集团洛德岛有限公司承办的绿化城市活动，国际机场附近种植了大量树木，导致对此并不熟悉的机长在大雾天气中由于前挡风玻璃过于洁净没有污渍进而错误判断进近路线。另一方面飞机中控系统被植入了名为 Torjan/NaVid-19 的病毒导致中控系统错误判断攻角并下达错误的大幅度拉升与俯冲命令进一步恶化局势，令机长疲于应对，最后酿成惨剧。\n在事故调查报告中 MTSB 建议对所有由国外的环保组织参与的活动中涉及机场、航线等方面的内容以及相关视频进行全面检查，并建议飞机的中控系统安装 996 福报卫士以避免病毒植入。",
    }, {
        title: "我们是在 KO 我们自己",
        text: "——卢时蛙，2020 年 4 月 1 日\n近期我司对常旅客发起了一次调查问卷活动，旨在收集常旅客们对我司运营服务的评价、意见和建议。常旅客们纷纷建言献策，提出了一些宝贵意见，摘录如下——\n一位不愿透露姓名的铁路系统职工表示：我司飞机经济舱的内饰方向错了（指过多使用绿色装饰），商务舱的配件徒增功耗（指点烟器震动频率提升到了 10 GHZ），头等舱的服务感知不强（指没有小姐姐空乘，左边右边全是男妈妈）。我司客户服务部副经理克劳德·伞瑟特认为该评价有失公允，充满了妥协，这绝对是来砸场子的。\n一位相当愿意透露姓名的张三（化名）表示：我司服务水平相当得高，只需要十万甚至九万越南盾，就能为李四点播一曲由 Bag Raiders 创作的《Shooting Stars》。我司运营部经理船越只西表示虽然这首曲子是友商寒霜航空公司的曲子，但希望这种大快所有人心的大好事也能令李四可以坐和放宽。\n一位自称奥恩加尔的常旅客表示他已经搭乘我司航班444次共计4444小时，他已经爱上乘坐我司航班，并鼓励我们“不要停下来啊，jojo”，但查我司并无名为jojo、周周或娇娇的人士。\n一位带着黑框眼镜的旅客指出：我敢大胆预言，如果飞机起飞后 8 分钟内有为旅客上饮料，这航司的服务质量就肯定行，我的微博是 @旅客Cat，欢迎对线。\n针对上述意见，我司总经理鲍勃·菲克斯认为“常旅客以为他们在第二层我们在第一层，实际上我们在第五层他们在第一层，这就是哲学。”",
    }, {
        title: "航空管制员都受不了的航空公司，是怎么持续运营到现在的？",
        text: "——Yoyogi Uehara，2020 年 4 月 1 日于新宿站\n萌娘运输安全委员会（Moegirl Transportation Safety Board，以下简称 MTSB）高级调查员 Unka Kogorou 近期在调查各机场事故的档案时，意外地发现：许多东亚地区大型机场的管制员，都对 TechnoBrain Airlines 颇有怨言。部分怨言摘录如下：\n“我怀疑这家公司的保养简直就是不存在。否则很难解释为何他们的 777-300 会像某城市的有轨电车那样刹不住！”——大阪伊丹机场管制员 Tanigo 先生\n“他们对保养似乎都不怎么上心，上周他们家的飞机机翼断裂就是证明。”——那霸机场管制员 Aragaki 小姐\n“我真系好想拒绝呢个【龙门粗口】嘅航空公司通过，每次听到佢地嘅呼叫基本冇好事！”——南方某机场管制员 Yurei 先生\n同时，MTSB 也发现这家航空公司的事故率、误点率、投诉率等方面可谓是“名列前茅”。甚至有线人向 MTSB 爆料，声称“TBA 的某次航班遇到紧急情况时，执飞该航班的机长 Tsu 先生，居然选择无脑推杆来试图解决问题，而副机长 Pierre-Cédric 先生，则选择无脑拉杆尝试解决问题”。\n当 MTSB 发信函向 TBA 公司询问时，TBA 的某高管居然如此答复“我们公司如此多事故是为了避免抹黑别的公司。”（据称某高原航空已对此言论发出强烈抗议）\n由于该答复实在无法令人信服，MTSB 决定择日对 TechnoBrain Airlines 进行突击检查。",
    }];
    const toWidget = new OO.ui.DropdownInputWidget({
        options: (() => {
            const options = [{
                data: SYMBOL_UNDEFINED,
                label: "请选择目的地",
            }];
            Object.keys(to).forEach((optgroup) => {
                options.push({
                    optgroup,
                });
                to[optgroup].forEach(({ label, data }) => {
                    options.push({
                        label,
                        data,
                    });
                });
            });
            return options;
        })(),
        classes: ["HorizontalLayout-50", "icon-tag"],
        icon: "mapPin",
    });
    const submitWidget
        = new OO.ui.ButtonInputWidget({
            type: "submit",
            useInputTag: true,
            label: "起飞！",
            flags: [
                "primary",
                "progressive",
            ],
            classes: ["HorizontalLayout-20"],
        });
    submitWidget.$element.on("click", () => {
        const value = toWidget.getValue();
        if (value === SYMBOL_UNDEFINED) {
            oouiDialog.alert("请选择目的地！", {
                title: "萌娘航空公司航班查询功能",
            });
        } else {
            window.open(`https://zh.moegirl.org.cn/${encodeURI(value)}`, "_self");
        }
        return false;
    });
    const fieldsetTransportation = new OO.ui.FieldsetLayout({
        label: "萌娘航空公司航班查询表",
        icon: "globe",
        items: [
            new OO.ui.Widget({
                text: "受疫情影响，部分目的地的当地防疫部门可能要求到港旅客进行相应的防疫措施。请旅客在出发前务必查询相关防疫信息，以免对旅程造成影响。",
            }),
            new OO.ui.FieldLayout(new OO.ui.Widget({
                content: [
                    new OO.ui.HorizontalLayout({
                        items: [
                            new OO.ui.DropdownInputWidget({
                                options: from.map((label) => ({
                                    data: label,
                                    label,
                                })),
                                classes: ["HorizontalLayout-50", "icon-home"],
                            }),
                            toWidget,
                        ],
                    }),
                ],
            }), {
                align: "top",
                label: "出发地与目的地",
            }),
            new OO.ui.FieldLayout(new OO.ui.Widget({
                content: [
                    new OO.ui.HorizontalLayout({
                        items: [
                            new OO.ui.TextInputWidget({
                                value: "2020-4-1",
                                readOnly: true,
                                // label: '出发日',
                                icon: "calendar",
                                classes: ["HorizontalLayout-40"],
                            }),
                            new OO.ui.TextInputWidget({
                                value: mw.config.get("wgUserName", "萌百娘"),
                                readOnly: true,
                                // label: '旅客信息',
                                icon: "userAvatar",
                                classes: ["HorizontalLayout-40"],
                            }),
                            submitWidget,
                        ],
                    }),
                ],
            }), {
                align: "top",
                label: "出发日与旅客信息",
            }),
        ],
    });
    const formTransportation = new OO.ui.FormLayout({
        items: [fieldsetTransportation],
    });
    const infoside = $("<" + 'div id="info"><' + 'div id="intro"><' + "/div><" + "/div>");
    const news = new OO.ui.FieldsetLayout({
        label: "近日新闻",
        icon: "articles",
        $content: $(neswList.map(({ title, text }) => `<${""}h3>${title}<${""}/h3>\n${text.split("\n").map((t) => `<${""}p>${t.trim()}<${""}/p>`).join("\n")}`).join("\n<" + "hr>\n")), // bulb repairer
    });
    infoside.find("#intro").after(news.$element);
    const intro = new OO.ui.FieldsetLayout({
        label: "我司介绍",
        icon: "info",
        $content: $(`<${""}h3>公司概况<${""}/h3>
            <${""}p>萌娘航空（Air Moegirl）是东亚的区域航空公司。成立于 2010 年 10 月 11 日，主要提供以东亚部分城市为出发点的航空客运业务。<${""}/p>
            <${""}p>目前机队规模：3 架播音 747-8、5 架空壳 A350、27 架脉岛 MD-13、174 架脉岛 DC-84。<${""}/p>
            <${""}p>目前公司共计有 ${stat.activeUserNumber} 位活跃员工，从成立至今已运行航班 ${stat.articleNumber} 架次。<${""}/p>`),
    });
    const ads = new OO.ui.FieldsetLayout({
        label: "为您推荐",
        icon: "newspaper",
        $content: $(`<${""}ul class="gallery mw-gallery-packed-overlay"><${""}li class="gallerybox" style="width: 287.33333333333px"><${""}div style="width: 287.33333333333px"><${""}div class="thumb" style="width: 285.33333333333px;"><${""}div style="margin:0px auto;"><${""}a href="/%E5%89%A7%E5%9C%BA%E7%89%88_%E7%B4%AB%E7%BD%97%E5%85%B0%E6%B0%B8%E6%81%92%E8%8A%B1%E5%9B%AD"><${""}img alt="剧场版 紫罗兰永恒花园" src="https://storage.moegirl.org.cn/moegirl/commons/thumb/f/fc/%E4%BB%8E%E6%B8%AF%E5%8F%A3%E7%9C%8B%E8%8E%B1%E9%A1%BF%E5%B8%82.jpg/428px-%E4%BB%8E%E6%B8%AF%E5%8F%A3%E7%9C%8B%E8%8E%B1%E9%A1%BF%E5%B8%82.jpg" width="286" height="120" srcset="https://storage.moegirl.org.cn/moegirl/commons/thumb/f/fc/%E4%BB%8E%E6%B8%AF%E5%8F%A3%E7%9C%8B%E8%8E%B1%E9%A1%BF%E5%B8%82.jpg/642px-%E4%BB%8E%E6%B8%AF%E5%8F%A3%E7%9C%8B%E8%8E%B1%E9%A1%BF%E5%B8%82.jpg 1.5x, https://storage.moegirl.org.cn/moegirl/commons/thumb/f/fc/%E4%BB%8E%E6%B8%AF%E5%8F%A3%E7%9C%8B%E8%8E%B1%E9%A1%BF%E5%B8%82.jpg/856px-%E4%BB%8E%E6%B8%AF%E5%8F%A3%E7%9C%8B%E8%8E%B1%E9%A1%BF%E5%B8%82.jpg 2x" data-file-width="3809" data-file-height="1603" /><${""}/a><${""}/div><${""}/div><${""}div class="gallerytextwrapper" style="width: 266px"><${""}div class="gallerytext"><${""}p><${""}a href="/%E5%89%A7%E5%9C%BA%E7%89%88_%E7%B4%AB%E7%BD%97%E5%85%B0%E6%B0%B8%E6%81%92%E8%8A%B1%E5%9B%AD" title="剧场版 紫罗兰永恒花园">春季特惠：<${""}br>广州市~莱顿市往返航班<${""}br>2333元起<${""}/a><${""}/p><${""}/div><${""}/div><${""}/div><${""}/li><${""}/ul>`),
    });
    const adsForm = new OO.ui.FormLayout({
        items: [ads],
    });
    const adsPanel = new OO.ui.PanelLayout({
        expanded: false,
        framed: true,
        padded: true,
        $content: adsForm.$element,
    });
    const ads1 = new OO.ui.FieldsetLayout({
        label: "为您推荐",
        icon: "newspaper",
        $content: $(`<${""}ul class="gallery mw-gallery-packed-overlay"><${""}li class="gallerybox" style="width: 215.33333333333px"><${""}div style="width: 215.33333333333px"><${""}div class="thumb" style="width: 213.33333333333px;"><${""}div style="margin:0px auto;"><${""}a href="/%E4%BD%A0%E7%9A%84%E5%90%8D%E5%AD%97"><${""}img alt="你的名字" src="https://storage.moegirl.org.cn/moegirl/commons/thumb/0/0a/%E9%99%A8%E7%9F%B3%E4%BA%8B%E4%BB%B6%E5%90%8E%E7%9A%84%E7%B3%B8%E5%AE%88%E7%94%BA.jpg/320px-%E9%99%A8%E7%9F%B3%E4%BA%8B%E4%BB%B6%E5%90%8E%E7%9A%84%E7%B3%B8%E5%AE%88%E7%94%BA.jpg" width="214" height="120" srcset="https://storage.moegirl.org.cn/moegirl/commons/thumb/0/0a/%E9%99%A8%E7%9F%B3%E4%BA%8B%E4%BB%B6%E5%90%8E%E7%9A%84%E7%B3%B8%E5%AE%88%E7%94%BA.jpg/480px-%E9%99%A8%E7%9F%B3%E4%BA%8B%E4%BB%B6%E5%90%8E%E7%9A%84%E7%B3%B8%E5%AE%88%E7%94%BA.jpg 1.5x, https://storage.moegirl.org.cn/moegirl/commons/thumb/0/0a/%E9%99%A8%E7%9F%B3%E4%BA%8B%E4%BB%B6%E5%90%8E%E7%9A%84%E7%B3%B8%E5%AE%88%E7%94%BA.jpg/640px-%E9%99%A8%E7%9F%B3%E4%BA%8B%E4%BB%B6%E5%90%8E%E7%9A%84%E7%B3%B8%E5%AE%88%E7%94%BA.jpg 2x" data-file-width="1920" data-file-height="1080" /><${""}/a><${""}/div><${""}/div><${""}div class="gallerytextwrapper" style="width: 194px"><${""}div class="gallerytext"><${""}p><${""}a href="/%E4%BD%A0%E7%9A%84%E5%90%8D%E5%AD%97" title="你的名字">今日推荐：<${""}br>废墟探索之旅：奇迹之镇<${""}/a><${""}/p><${""}/div><${""}/div><${""}/div><${""}/li><${""}li class="gallerybox" style="width: 215.33333333333px"><${""}div style="width: 215.33333333333px"><${""}div class="thumb" style="width: 213.33333333333px;"><${""}div style="margin:0px auto;"><${""}a href="/%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6"><${""}img alt="爱上火车" src="https://storage.moegirl.org.cn/moegirl/commons/thumb/4/45/%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6-%E6%B1%A4%E5%8C%BB%E7%AB%99%E7%AB%99%E5%8F%B0CG.png/320px-%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6-%E6%B1%A4%E5%8C%BB%E7%AB%99%E7%AB%99%E5%8F%B0CG.png" width="214" height="120" srcset="https://storage.moegirl.org.cn/moegirl/commons/thumb/4/45/%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6-%E6%B1%A4%E5%8C%BB%E7%AB%99%E7%AB%99%E5%8F%B0CG.png/480px-%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6-%E6%B1%A4%E5%8C%BB%E7%AB%99%E7%AB%99%E5%8F%B0CG.png 1.5x, https://storage.moegirl.org.cn/moegirl/commons/thumb/4/45/%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6-%E6%B1%A4%E5%8C%BB%E7%AB%99%E7%AB%99%E5%8F%B0CG.png/640px-%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6-%E6%B1%A4%E5%8C%BB%E7%AB%99%E7%AB%99%E5%8F%B0CG.png 2x" data-file-width="1280" data-file-height="720" /><${""}/a><${""}/div><${""}/div><${""}div class="gallerytextwrapper" style="width: 194px"><${""}div class="gallerytext"><${""}p><${""}a href="/%E7%88%B1%E4%B8%8A%E7%81%AB%E8%BD%A6" title="爱上火车">萌航—御一夜市联动旅游套票<${""}br>现已发售<${""}/a><${""}/p><${""}/div><${""}/div><${""}/div><${""}/li><${""}/ul>`),
    });
    const ads1Form = new OO.ui.FormLayout({
        items: [ads1],
    });
    const ads1Panel = new OO.ui.PanelLayout({
        expanded: false,
        framed: true,
        padded: true,
        $content: ads1Form.$element,
    });
    infoside.find("#intro").append(intro.$element);
    if (!isMobile) {
        news.$element.find(".oo-ui-fieldsetLayout-group").after(infoside.find("#intro"));
    }
    const info = new OO.ui.Widget({
        $content: infoside,
    });
    const formIntro = new OO.ui.FormLayout({
        items: [info],
    });
    const formPanel = new OO.ui.PanelLayout({
        expanded: false,
        framed: true,
        padded: true,
        $content: formTransportation.$element,
    });
    const introPanel = new OO.ui.PanelLayout({
        expanded: false,
        framed: true,
        padded: true,
        $content: formIntro.$element,
    });
    self.empty();
    self.append(formPanel.$element);
    self.append(adsPanel.$element);
    self.append(introPanel.$element);
    self.append(ads1Panel.$element);
}]);
