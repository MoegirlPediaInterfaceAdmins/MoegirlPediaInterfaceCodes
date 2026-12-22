"use strict";
/* 问就是2020年复刻 */
(window.RLQ ||= []).push([[
    "jquery",
    "mediawiki.base",
], async () => {
    if (location.href.includes("MoeWalker=1")) {
        return;
    }
    if ((mw.config.get("wgCurRevisionId") || -1) !== mw.config.get("wgRevisionId")
        || (mw.config.get("wgCurRevisionId") || -1) !== mw.config.get("wgDiffOldId", mw.config.get("wgCurRevisionId"))) {
        return;
    }
    const isMainpage = mw.config.get("wgPageName") === "Mainpage";
    const now = new Date();
    now.setTime(now.getTime() - now.getTimezoneOffset() * 60000);
    if (isMainpage && !now.toISOString().startsWith("2021-04-01T")) {
        return;
    }
    const isMobile = mw.config.get("skin") === "MoeMobileSkin";
    await $.ready;
    const stat = {
        activeUserNumber: $(isMainpage ? "#mainpage-a > div.mainpage-box > div.mainpage-1stcontent > p:nth-child(1) > a:nth-child(2)" : "#activeUserNumber").text(),
        articleNumber: $(isMainpage ? "#mainpage-a > div.mainpage-box > div.mainpage-1stcontent > p:nth-child(1) > a:nth-child(1)" : "#articleNumber").text(),
    };
    const style = document.createElement("style");
    style.id = "AprilFoolsDay2021_CSS";
    style.textContent = "/* WIDGET:JS-CSS */";
    document.head.append(style);
    if (!isMainpage) {
        mw.loader.load(`https://zh.moegirl.org.cn/load.php?debug=false&lang=zh-cn&modules=mediawiki.page.gallery.styles&only=styles&skin=${mw.config.get("skin")}`, "text/css");
    }
    const self = $(isMainpage ? "#mf-centercontainer" : "#mw-content-text");
    self.html("<" + "center><" + "big>加载中……<" + "/big><" + "/center>");
    const map = {
        text: {
            "#n-mainpage-description > a": ["超梦……"],
            "#n-randompage > a": ["旧闻拾遗"],
            "#n-recentchanges > a": ["新闻速览"],
            "#n-log > a": ["编审记录"],
            "#n-newfiles > a": ["新闻素材"],
            "#n-讨论版 > a": ["记者会议"],

            "#n-help > a": ["订票指南"],
            "#n-沙盒 > a": ["洋葱新闻"],
            "#n-Wiki入门 > a": ["投稿方式"],
            "#n-萌百编辑教程 > a": ["投稿教程"],
            "#n-编辑规范 > a": ["投稿须知"],
            "#n-创建新条目 > a": ["新闻投稿"],
            "#n-请求创建条目 > a": ["现正跟进"],

            "#t-whatlinkshere > a": ["相关新闻"],
            "#t-recentchangeslinked > a": ["新闻联动"],
            "#t-upload > a": ["上传素材"],
            "#t-specialpages > a": ["用户中心"],
            "#t-info > a": ["新闻信息"],

            "#pt-mytalk > a": ["我的留言板"],
            "#pt-preferences > a": ["我的设置"],
            "#pt-watchlist > a": ["管理我的订阅"],
            "#pt-mycontris > a": ["我的投稿"],

            "#firstHeading": ["策马扬鞭，与时俱进——萌娘百科新闻中心"],
            "#footer-moegirl > ul:nth-child(1) > h4": ["关注萌娘百科新闻中心"],
            "#footer-places-about > a": ["萌娘百科新闻中心"],
            "#footer-moegirl > span": ["萌娘百科®是注册商标。"],
        },
        attr: {
            "#n-mainpage-description > a": ["href", "https://zh.moegirl.org.cn/Mainpage?MoeWalker=1"],
            "#p-logo > a": ["href", "https://zh.moegirl.org.cn/Mainpage?MoeWalker=1"],
            "#searchInput": ["placeholder", "搜索新闻……"],
            "#firstHeading": ["style", "display: block!important"],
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
            "#siteSub, #contentSub": [],
        },
        css: {
            "#footer-moegirl > ul:nth-child(1)": ["width", "150px"],
            /* "#p-logo": [{
                background: "url(https://storage.moegirl.org.cn/moegirl/commons/9/92/%E5%85%A8%E8%90%8C%E5%A8%98%E7%A9%BA%E8%BE%93AirMoegirl.png) no-repeat top left #f6f6f6",
                "margin-top": "1em",
            }],
            body: ["background", "#f6f6f6"], */
            "#footer-info-copyright": ["min-height", "165px"],
        },
        addClass: {
            body: ["AprilFoolsDay2021"],
        },
        height: {
            /* "#p-logo": [234], */
        },
    };
    Object.keys(map).forEach((method) => {
        Object.keys(map[method]).forEach((selector) => {
            $(selector)[method](...map[method][selector]);
        });
    });
    const copy = $('body > div[style="position: absolute; left: -99999px; z-index: -99999;"]');
    if (copy[0]) {
        copy.html(copy.html().replace("萌娘百科", "萌娘百科新闻中心"));
    }
    await mw.loader.using("oojs-ui");
    const neswList = [
        {
            title: "萌娘百科于 3 月 29 日赴香港交易所二次上市",
            text: "——安娜，2021 年 3 月 29 日于上海\nMoegirlPedia Inc.（萌娘百科，以下简称萌百）在港交所主板上市，代码1010.HK。发行价808港元（678.7人民币），参照其在纳斯达克3月22日收市价114.514美元（750.4217人民币）确定，略有上浮。\n在上海中华艺术宫的上市仪式现场，萌娘百科董事长兼CEO陈睿（记者注：非哔哩哔哩公司董事长兼CEO陈睿）及9名公司高管共同敲锣庆贺。\n萌娘百科董事长兼CEO陈睿致辞表示：“11年来，萌百一直是中国最有活力、最有创造力的百科社区。用户因为能在萌百上看到自己喜欢的内容而快乐，创作者们因为‘萌百编辑’这个身份而自豪。”“今天，我们回到香港上市，回到属于中国的资本市场。站在今天，展望未来，我一直相信‘新闻化’是一个巨大的浪潮，是一个必然的趋势。随着设备和技术的升级，新闻必然会成为互联网内容的主流，新闻创作将改变每个人的生活，深入到社会的方方面面。”(完)",
        },
        {
            title: "萌娘百科所属，萌娘化虚拟UP主企划“萌幻果实”正式启动！",
            text: "——布瑞吉·赤肯，2021 年 4 月 1 日\n萌幻果实企划，为萌娘百科所属的非盈利性质虚拟UP主企划，旨在以虚拟UP主这一现较流行的活动形式，发扬萌娘化创作之乐趣。\n萌幻果实一期生——萌百娘，萌薇，即日起以虚拟UP主的身份出道，并开始进行直播等活动，希望各位可以持续关注！\n欢迎各位有志有意加入本企划者！联系邮箱：granmoegirlfantasy@moegirl.org",
        },
        {
            title: "震惊！暖宫秋日的作者竟然是他？！背后的原因令人暖心……",
            text: "——西弗洛夫斯基，2021 年 4 月 1 日\n霓虹国前资政否单魏一在自己的社交媒体账户上宣布知名轻小说《暖宫秋日系列》的作者谷李朵即是他自己。同时，其还披露了现任资政元年宣君与《摇摆露营》系列作者 Afro 实为同一人。\n元年宣君在社交媒体上回复称，这一事实本是其准备保守终生的秘密，连 COMIC FUZ 的责编都不知道其真实身份，希望前资政否单魏一不要挑起漫画党内部矛盾，以免使得更多党内高层的另一身份暴露。\n据本社一位不愿透露姓名的上海黄先生透露，漫画党高层中可能有高达八成的官员都在不同ACGN领域有创作经历。",
        },
        {
            title: "一周树人秀（第 13 期开场白）",
            text: "——拉一哈一次（笔名：陆逊），2021 年 4 月 1 日\n晚上好，萌娘百科。\n昨天的挂删乐透，最终结果是满打满算整整三十个。\n多亏了某些人的迷惑条目，光用语区就挂了十个。但有一个页面挂错了，我看你们全得赔钱，因为行政员们肯定咽不下这口气。\n公用沙盒再次遭到破坏，沙盒模板遭人删除，又是迷惑编辑干的好事。\n同时在音乐区的新条目里，维护组还在为破坏者的受害条目收拾。\n而看分类树嘛……好吧……分类树还是那个分类树。\n我是你们的铁哥们拉哈布雷亚，和我一起，开始转身新闻区的新一天吧！",
        },
        {
            title: "国际快讯",
            text: "——2021 年 4 月 1 日\n<ul><li>因应全球航空交通停滞，全萌娘空输宣布申请破产，将遣散旗下38名员工，并于2021年4月1日停止服务。</li><li>小麦科技董事长雷永好宣布将与萌娘百科母公司合作，成立全资子公司，使用账上充裕的现金流研发智能开车技术，由十瓦辛格担任子公司的董事长。</li><li>近期，记者从 RookieStar 公司了解到，受莱斯特·布什邀请，川建国将担任旗下新作 <i>Great Terraria Again Ⅵ</i> （以下简称 GTAⅥ）的首席编剧官，而其死对头乔拜华将会担任该作的首席动作设计。据悉，RookieStar 将会把 GTAⅥ 的游戏背景设定在虚构的美国圣蒂亚戈州（San Diagram，以明尼苏达州为范本），玩家可随意地在荒漠间和虚构的城市圣麦格（San Maga，以明尼阿波利斯市为范本）中漫游。</li><li>知名游戏制作人樱井考宏在腿特上表示，《任天宫明星大乱斗 超级无敌威力加强版》下一个 DLC 斗士将是前北美任天宫总裁雷吉纳特，还将发售对应的 amiibo。外媒 FNews 就此事称此事得到了任天宫企划开发本部长高轿申也的证实，并称该消息将于 2021 年 E3 正式公布。</li><li>知名漫画作家Cool教信者在其社交媒体宣布，近期将推出一款以其作品角色为主的养成类游戏「 Breast Collection 」。除了其笔下诸多巨乳女角色，包括《星期一的丰满》等作品不久后也将会参战。</li><li>援神 1.14 版本将于今日上线。版本更新后，将开启「鱼龙灯昼」角色限定祈愿。届时「刻晋传说任务」将同步开放，旅行者可消耗 514 把「传说钥匙」解锁任务。</li><li>今日，微机百科决定成立子公司“微机移动”，将努力为用户提供高质量的通讯网络服务。 微机移动执行总裁范·巴埃萨透露，微机移动将使用空格扩展公司的名为“猩恋”的最新技术，为用户提供无需基站且覆盖范围极广的网络连接。但网络通讯专家余教授对此持怀疑态度，他表示猩恋目前还是处于测试阶段的技术，运行稳定性还不能达标。此外，他还表达了对于城市场景和地下场景信号连接性的担忧。</li><li>萌娘百科由于<ruby><rb data-id=\"template-ruby\">受到旧帽疫情冲击工作效率下降<span class=\"template-ruby-hidden\">（</span></rb><rt style=\"font-size:0.75em\"><span title=\"\" class=\"heimu aprilfools-2021-spoiler\">摸鱼真的好爽</span></rt><span class=\"template-ruby-hidden\">）</span></ruby>，宣布将会复刻去年的季节活动。此举或引发对于萌娘百科议事效率的担忧。</li><li>本报快讯，管人赫梅斯·H·阿斯卡兰娜由于迫于维持生计，决定在萌娘萌娘弹幕网进行直播，首播时间在4月1日晚18点。</li></ul>",
        },
    ];
    const infoside = $("<" + 'div id="info"><' + 'div id="intro"><' + "/div><" + "/div>");
    const news = new OO.ui.FieldsetLayout({
        label: "新闻一览",
        icon: "articles",
        $content: $(neswList.map(({ title, text }) => `<${""}h3>${title}<${""}/h3>\n${text.split("\n").map((t) => `<${""}p>${t.trim()}<${""}/p>`).join("\n")}`).join("\n<" + "hr>\n")), // bulb repairer
    });
    infoside.find("#intro").after(news.$element);
    const intro = new OO.ui.FieldsetLayout({
        label: "我司介绍",
        icon: "info",
        $content: $(`<${""}h3>公司概况<${""}/h3>
            <${""}p>萌娘百科是国内首屈二指的百科类网站，成立于 2010 年 10 月 11 日。萌娘百科新闻部的主要业务是向读者提供以简体中文为主的国内外热点新闻。<${""}/p>`).add($("<" + "p/>").text(`目前新闻部有 1 位主任编辑，3 位责任编辑，5 位编辑，29 位编辑助理，${stat.activeUserNumber} 位记者，从成立至今已发表各类新闻共计 ${stat.articleNumber} 份。`)),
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
    const introPanel = new OO.ui.PanelLayout({
        expanded: false,
        framed: true,
        padded: true,
        $content: formIntro.$element,
    });
    self.empty();
    self.append(introPanel.$element);
    mw.hook("moegirl.heimu.content").fire();
}]);
