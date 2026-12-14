# Widget 迁移清单

本清单对应 2026-12-13 中文站和共享站 Widget 命名空间本次迁入页面的最新修订。原页与修订历史保留作者归属及许可；本次迁入不变更其许可。

- 按 #1251 拆分：`readme.wiki` 仅存说明，脚本和样式分别使用 `script.js` / `script.mjs`、`style.css`。由脚本在运行时注入的静态 CSS 可用 `script.css`，保留原来的注入位置。
- `legacy/` 仅存未完成迁移的原稿，不进入自动构建。调用时显示的 HTML 应移到调用方；自定义 Smarty 的参数、分支和转义需另行迁移。构建器只生成资源标签及按名称去重的条件。
- 本次不部署。`legacy/` 中的原稿仍以两站现有页面为准，请勿据此下线站内微件。

| 站点 | Widget | 处理 | 仓库路径 / 说明 |
| --- | --- | --- | --- |
| zh | [MissingPageSearch（原名：404search）](https://zh.moegirl.org.cn/index.php?oldid=8808769) | 拆分 | `zh/MissingPageSearch` |
| zh | [AcfunVideo](https://zh.moegirl.org.cn/index.php?oldid=8075125) | 暂不构建 | `legacy/zh/AcfunVideo/page.wiki`；需处理 ESLint / Stylelint 检查。 |
| zh | [Akalin](https://zh.moegirl.org.cn/index.php?oldid=8175614) | 拆分 | `zh/Akalin` |
| zh | [AkIndexSupplement](https://zh.moegirl.org.cn/index.php?oldid=8075148) | 暂不构建 | `legacy/zh/AkIndexSupplement/page.wiki`；需处理 ESLint 检查。 |
| zh | [Aktext](https://zh.moegirl.org.cn/index.php?oldid=8764436) | 拆分 | `zh/Aktext` |
| zh | [AppleMusic](https://zh.moegirl.org.cn/index.php?oldid=8396770) | 暂不构建 | `legacy/zh/AppleMusic/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Applybutton](https://zh.moegirl.org.cn/index.php?oldid=8792260) | 暂不构建 | `legacy/zh/Applybutton/page.wiki`；需处理 ESLint 检查。 |
| zh | [AprilFoolsDay2019](https://zh.moegirl.org.cn/index.php?title=Widget:AprilFoolsDay2019&oldid=8808337) | 拆分 | `zh/AprilFoolsDay2019` |
| zh | [AprilFoolsDay2020](https://zh.moegirl.org.cn/index.php?oldid=8435021) | 暂不构建 | `legacy/zh/AprilFoolsDay2020/page.wiki`；资源标签有额外属性或多个入口，需核对调用。 |
| zh | [AprilFoolsDay2021](https://zh.moegirl.org.cn/index.php?oldid=8435022) | 暂不构建 | `legacy/zh/AprilFoolsDay2021/page.wiki`；资源标签有额外属性或多个入口，需核对调用。 |
| zh | [ArchiveLink](https://zh.moegirl.org.cn/index.php?oldid=8682179) | 拆分 | `zh/ArchiveLink` |
| zh | [BAChar](https://zh.moegirl.org.cn/index.php?oldid=8764437) | 暂不构建 | `legacy/zh/BAChar/page.wiki`；需处理 ESLint 检查。 |
| zh | [Bandcamp](https://zh.moegirl.org.cn/index.php?oldid=8396232) | 暂不构建 | `legacy/zh/Bandcamp/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [BatchCheckUser](https://zh.moegirl.org.cn/index.php?oldid=8760755) | 暂不构建 | `legacy/zh/BatchCheckUser/page.wiki`；需处理 ESLint 检查。 |
| zh | [BatchDelete](https://zh.moegirl.org.cn/index.php?oldid=8765261) | 暂不构建 | `legacy/zh/BatchDelete/page.wiki`；源码不能按现有规则打包，需先修整。 |
| zh | [BatchEdit](https://zh.moegirl.org.cn/index.php?oldid=8770980) | 保留现有库内源码 | `zh/BatchEdit`  |
| zh | [BatchMove](https://zh.moegirl.org.cn/index.php?oldid=8764440) | 暂不构建 | `legacy/zh/BatchMove/page.wiki`；需处理 ESLint 检查。 |
| zh | [BatchUndelete](https://zh.moegirl.org.cn/index.php?oldid=8766163) | 暂不构建 | `legacy/zh/BatchUndelete/page.wiki`；需处理 ESLint 检查。 |
| zh | [BatchUpload](https://zh.moegirl.org.cn/index.php?oldid=8784624) | 暂不构建 | `legacy/zh/BatchUpload/page.wiki`；需处理 ESLint 检查。 |
| zh | [BilibiliCollectorSetting](https://zh.moegirl.org.cn/index.php?oldid=8372128) | 暂不构建 | `legacy/zh/BilibiliCollectorSetting/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [BilibiliCollectorStat](https://zh.moegirl.org.cn/index.php?oldid=8075252) | 暂不构建 | `legacy/zh/BilibiliCollectorStat/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [BilibiliCollectorStatHistory](https://zh.moegirl.org.cn/index.php?oldid=8075255) | 拆分 | `zh/BilibiliCollectorStatHistory` |
| zh | [BilibiliCount](https://zh.moegirl.org.cn/index.php?oldid=8668571) | 拆分 | `zh/BilibiliCount` |
| zh | [BilibiliUP](https://zh.moegirl.org.cn/index.php?oldid=8668572) | 暂不构建 | `legacy/zh/BilibiliUP/page.wiki`；需处理 ESLint 检查。 |
| zh | [BilibiliVideo](https://zh.moegirl.org.cn/index.php?oldid=8727651) | 暂不构建 | `legacy/zh/BilibiliVideo/page.wiki`；需处理 ESLint / Stylelint 检查。 |
| zh | [BrokenPageLink](https://zh.moegirl.org.cn/index.php?oldid=8075259) | 暂不构建 | `legacy/zh/BrokenPageLink/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Carousel](https://zh.moegirl.org.cn/index.php?oldid=8668573) | 拆分 | `zh/Carousel` |
| zh | [CatPageLink](https://zh.moegirl.org.cn/index.php?oldid=8075263) | 暂不构建 | `legacy/zh/CatPageLink/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Choose](https://zh.moegirl.org.cn/index.php?oldid=8062514) | 暂不构建 | `legacy/zh/Choose/page.wiki`；脚本标签带 ID，先核对调用及对标签的依赖。 |
| zh | [CloserButton](https://zh.moegirl.org.cn/index.php?oldid=1406493) | 拆分 | `zh/CloserButton` |
| zh | [ColorToggle](https://zh.moegirl.org.cn/index.php?oldid=588645) | 暂不构建 | `legacy/zh/ColorToggle/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Countdown](https://zh.moegirl.org.cn/index.php?oldid=8075270) | 拆分 | `zh/Countdown` |
| zh | [DeceasedPerson](https://zh.moegirl.org.cn/index.php?oldid=8075268) | 拆分 | `zh/DeceasedPerson` |
| zh | [Echart](https://zh.moegirl.org.cn/index.php?oldid=8075276) | 暂不构建 | `legacy/zh/Echart/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [EditWarWarning](https://zh.moegirl.org.cn/index.php?oldid=8700653) | 拆分 | `zh/EditWarWarning` |
| zh | [FateCalculator](https://zh.moegirl.org.cn/index.php?oldid=8075278) | 暂不构建 | `legacy/zh/FateCalculator/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [GadgetsPreferencesToc](https://zh.moegirl.org.cn/index.php?oldid=8375433) | 暂不构建 | `legacy/zh/GadgetsPreferencesToc/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [GadgetsToc](https://zh.moegirl.org.cn/index.php?oldid=8375431) | 暂不构建 | `legacy/zh/GadgetsToc/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [GHIACodeBody](https://zh.moegirl.org.cn/index.php?oldid=8075283) | 拆分 | `zh/GHIACodeBody` |
| zh | [GirlsFrontline](https://zh.moegirl.org.cn/index.php?oldid=8434992) | 暂不构建 | `legacy/zh/GirlsFrontline/page.wiki`；资源标签有额外属性或多个入口，需核对调用。 |
| zh | [Heading](https://zh.moegirl.org.cn/index.php?oldid=4122958) | 暂不构建 | `legacy/zh/Heading/page.wiki`；含调用时输出的 HTML，需将 HTML 移至调用方。 |
| zh | [HelpBox](https://zh.moegirl.org.cn/index.php?oldid=3875040) | 暂不构建 | `legacy/zh/HelpBox/page.wiki`；旧脚本未统一去重，需核对同页重复调用。 |
| zh | [HideTocChildren](https://zh.moegirl.org.cn/index.php?oldid=6569512) | 拆分 | `zh/HideTocChildren` |
| zh | [HighBrightnessMod](https://zh.moegirl.org.cn/index.php?oldid=8076381) | 拆分 | `zh/HighBrightnessMod` |
| zh | [Hover](https://zh.moegirl.org.cn/index.php?oldid=8076383) | 拆分 | `zh/Hover` |
| zh | [Html5media](https://zh.moegirl.org.cn/index.php?oldid=7765165) | 暂不构建 | `legacy/zh/Html5media/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [Html5mediaAudio](https://zh.moegirl.org.cn/index.php?oldid=910024) | 暂不构建 | `legacy/zh/Html5mediaAudio/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [IfUserGroup](https://zh.moegirl.org.cn/index.php?oldid=8076405) | 暂不构建 | `legacy/zh/IfUserGroup/page.wiki`；需处理 ESLint 检查。 |
| zh | [InterfaceScriptActivities](https://zh.moegirl.org.cn/index.php?oldid=8076417) | 拆分 | `zh/InterfaceScriptActivities` |
| zh | [KancolleFloatingMap](https://zh.moegirl.org.cn/index.php?oldid=8076419) | 暂不构建 | `legacy/zh/KancolleFloatingMap/page.wiki`；需处理 ESLint 检查。 |
| zh | [KizunaAIFace](https://zh.moegirl.org.cn/index.php?oldid=8434994) | 拆分 | `zh/KizunaAIFace` |
| zh | [LargeNavbox](https://zh.moegirl.org.cn/index.php?oldid=8075343) | 暂不构建 | `legacy/zh/LargeNavbox/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [LinkBox](https://zh.moegirl.org.cn/index.php?oldid=8076459) | 暂不构建 | `legacy/zh/LinkBox/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [LrcPlayer](https://zh.moegirl.org.cn/index.php?oldid=8076436) | 暂不构建 | `legacy/zh/LrcPlayer/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [MagicWordsForNonSysop](https://zh.moegirl.org.cn/index.php?oldid=8076462) | 暂不构建 | `legacy/zh/MagicWordsForNonSysop/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Mainpage](https://zh.moegirl.org.cn/index.php?oldid=8785270) | 暂不构建 | `legacy/zh/Mainpage/page.wiki`；含调用时输出的 HTML，需将 HTML 移至调用方。 |
| zh | [Mask](https://zh.moegirl.org.cn/index.php?oldid=8396769) | 拆分 | `zh/Mask` |
| zh | [Mermaid](https://zh.moegirl.org.cn/index.php?oldid=8763294) | 暂不构建 | `legacy/zh/Mermaid/page.wiki`；旧脚本未统一去重，需核对同页重复调用。 |
| zh | [MGP10An](https://zh.moegirl.org.cn/index.php?oldid=8420311) | 暂不构建 | `legacy/zh/MGP10An/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [MMDPreviewer](https://zh.moegirl.org.cn/index.php?oldid=5919222) | 拆分 | `zh/MMDPreviewer` |
| zh | [Moegirlstats](https://zh.moegirl.org.cn/index.php?oldid=4249568) | 暂不构建 | `legacy/zh/Moegirlstats/page.wiki`；含调用时输出的 HTML，需将 HTML 移至调用方。 |
| zh | [Music163](https://zh.moegirl.org.cn/index.php?oldid=8075197) | 暂不构建 | `legacy/zh/Music163/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [MWFilter](https://zh.moegirl.org.cn/index.php?oldid=8577093) | 暂不构建 | `legacy/zh/MWFilter/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Nico](https://zh.moegirl.org.cn/index.php?oldid=1708008) | 暂不构建 | `legacy/zh/Nico/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [NiconicoCount](https://zh.moegirl.org.cn/index.php?oldid=8076484) | 暂不构建 | `legacy/zh/NiconicoCount/page.wiki`；需处理 ESLint 检查。 |
| zh | [NoReferer](https://zh.moegirl.org.cn/index.php?oldid=8396218) | 拆分 | `zh/NoReferer` |
| zh | [NospzGothicMoe](https://zh.moegirl.org.cn/index.php?oldid=4904801) | 拆分 | `zh/NospzGothicMoe` |
| zh | [NoSubpage](https://zh.moegirl.org.cn/index.php?oldid=8080215) | 拆分 | `zh/NoSubpage` |
| zh | [PageLang](https://zh.moegirl.org.cn/index.php?oldid=8080223) | 拆分 | `zh/PageLang` |
| zh | [PhotransButton](https://zh.moegirl.org.cn/index.php?oldid=8080225) | 暂不构建 | `legacy/zh/PhotransButton/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [PhotransButton2](https://zh.moegirl.org.cn/index.php?oldid=8668574) | 暂不构建 | `legacy/zh/PhotransButton2/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [PrefixindexListTable](https://zh.moegirl.org.cn/index.php?oldid=8080228) | 暂不构建 | `legacy/zh/PrefixindexListTable/page.wiki`；旧去重条件的作用域与构建器不同，需核对行为。 |
| zh | [QQHashRegister](https://zh.moegirl.org.cn/index.php?oldid=8420275) | 拆分 | `zh/QQHashRegister` |
| zh | [QQVerify](https://zh.moegirl.org.cn/index.php?oldid=8765976) | 暂不构建 | `legacy/zh/QQVerify/page.wiki`；需处理 ESLint / Stylelint 检查。 |
| zh | [QQVideo](https://zh.moegirl.org.cn/index.php?oldid=5687384) | 拆分 | `zh/QQVideo` |
| zh | [Sina](https://zh.moegirl.org.cn/index.php?oldid=4223863) | 暂不构建 | `legacy/zh/Sina/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [SortSubpageList](https://zh.moegirl.org.cn/index.php?oldid=2089812) | 暂不构建 | `legacy/zh/SortSubpageList/page.wiki`；旧页面结构或载入方式不符合构建约定。 |
| zh | [Soundcloud](https://zh.moegirl.org.cn/index.php?oldid=8396226) | 暂不构建 | `legacy/zh/Soundcloud/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Spotify](https://zh.moegirl.org.cn/index.php?oldid=8075315) | 暂不构建 | `legacy/zh/Spotify/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Sprites](https://zh.moegirl.org.cn/index.php?oldid=1408761) | 暂不构建 | `legacy/zh/Sprites/page.wiki`；需处理 ESLint 检查。 |
| zh | [StringSearch](https://zh.moegirl.org.cn/index.php?oldid=7476234) | 拆分 | `zh/StringSearch`  |
| zh | [TableColor](https://zh.moegirl.org.cn/index.php?oldid=8786492) | 暂不构建 | `legacy/zh/TableColor/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [TalkPage](https://zh.moegirl.org.cn/index.php?oldid=8372896) | 拆分 | `zh/TalkPage` |
| zh | [TalkToc](https://zh.moegirl.org.cn/index.php?oldid=8396239) | 暂不构建 | `legacy/zh/TalkToc/page.wiki`；资源标签有额外属性或多个入口，需核对调用。 |
| zh | [Teemo](https://zh.moegirl.org.cn/index.php?oldid=548752) | 暂不构建 | `legacy/zh/Teemo/page.wiki`；需处理 ESLint 检查。 |
| zh | [TemplateAsyncLoad](https://zh.moegirl.org.cn/index.php?oldid=8668575) | 拆分 | `zh/TemplateAsyncLoad` |
| zh | [TextToggleDisplay](https://zh.moegirl.org.cn/index.php?oldid=8075141) | 暂不构建 | `legacy/zh/TextToggleDisplay/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [TimeSinceLastEdit](https://zh.moegirl.org.cn/index.php?oldid=8080263) | 暂不构建 | `legacy/zh/TimeSinceLastEdit/page.wiki`；需处理 ESLint 检查。 |
| zh | [Toc2Table](https://zh.moegirl.org.cn/index.php?oldid=8799428) | 保留现有库内源码 | `zh/Toc2Table`  |
| zh | [Tochide](https://zh.moegirl.org.cn/index.php?oldid=5910246) | 暂不构建 | `legacy/zh/Tochide/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [Toggle](https://zh.moegirl.org.cn/index.php?oldid=8668577) | 暂不构建 | `legacy/zh/Toggle/page.wiki`；旧标签顺序与构建顺序不同，需核对是否能调整。 |
| zh | [TopicNavBar](https://zh.moegirl.org.cn/index.php?oldid=8667905) | 拆分 | `zh/TopicNavBar` |
| zh | [TracklistSongLengthCalc](https://zh.moegirl.org.cn/index.php?oldid=8167354) | 拆分 | `zh/TracklistSongLengthCalc` |
| zh | [UserGender](https://zh.moegirl.org.cn/index.php?oldid=8080248) | 拆分 | `zh/UserGender` |
| zh | [UserName](https://zh.moegirl.org.cn/index.php?oldid=8429431) | 拆分 | `zh/UserName`  |
| zh | [UserStatus](https://zh.moegirl.org.cn/index.php?oldid=8080252) | 拆分 | `zh/UserStatus` |
| zh | [UserTalkArchive](https://zh.moegirl.org.cn/index.php?oldid=8420279) | 拆分 | `zh/UserTalkArchive` |
| zh | [Vimeo](https://zh.moegirl.org.cn/index.php?oldid=5689448) | 暂不构建 | `legacy/zh/Vimeo/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [Vote](https://zh.moegirl.org.cn/index.php?oldid=8075291) | 拆分 | `zh/Vote` |
| zh | [WarshipGirls](https://zh.moegirl.org.cn/index.php?oldid=8435000) | 暂不构建 | `legacy/zh/WarshipGirls/page.wiki`；资源标签有额外属性或多个入口，需核对调用。 |
| zh | [WatchTalkPages](https://zh.moegirl.org.cn/index.php?oldid=8372890) | 拆分 | `zh/WatchTalkPages`  |
| zh | [Wglogo](https://zh.moegirl.org.cn/index.php?oldid=8075284) | 拆分 | `zh/Wglogo` |
| zh | [YoukuVideo](https://zh.moegirl.org.cn/index.php?oldid=8080295) | 暂不构建 | `legacy/zh/YoukuVideo/page.wiki`；需处理 ESLint / Stylelint 检查。 |
| zh | [YouTube](https://zh.moegirl.org.cn/index.php?oldid=1402545) | 暂不构建 | `legacy/zh/YouTube/page.wiki`；自定义 Smarty：调用方须接管参数、分支和转义。 |
| zh | [YoutubeChannel](https://zh.moegirl.org.cn/index.php?oldid=5853034) | 拆分 | `zh/YoutubeChannel` |
| zh | [YoutubeCount](https://zh.moegirl.org.cn/index.php?oldid=8122577) | 拆分 | `zh/YoutubeCount` |
| zh | [PageTilt（原名：强迫症）](https://zh.moegirl.org.cn/index.php?oldid=8808752) | 拆分 | `zh/PageTilt` |
| zh | [CollapsibleTag（原名：折叠标签）](https://zh.moegirl.org.cn/index.php?oldid=8808766) | 拆分 | `zh/CollapsibleTag` |
| zh | [Blur（原名：视觉模糊）](https://zh.moegirl.org.cn/index.php?oldid=8808761) | 拆分 | `zh/Blur` |
| commons | [BatchDelete](https://commons.moegirl.org.cn/index.php?oldid=2806477) | 暂不构建 | `legacy/commons/BatchDelete`；待对应 zh 原稿完成后恢复复用。 |
| commons | [BatchEdit](https://commons.moegirl.org.cn/index.php?oldid=2819424) | 保留现有库内源码 | `commons/BatchEdit`  |
| commons | [BatchUndelete](https://commons.moegirl.org.cn/index.php?oldid=2811506) | 暂不构建 | `legacy/commons/BatchUndelete`；待对应 zh 原稿完成后恢复复用。 |
| commons | [BatchUpload](https://commons.moegirl.org.cn/index.php?oldid=2808410) | 暂不构建 | `legacy/commons/BatchUpload`；待对应 zh 原稿完成后恢复复用。 |
| commons | [PrefixindexListTable](https://commons.moegirl.org.cn/index.php?oldid=904896) | 暂不构建 | `legacy/commons/PrefixindexListTable`；待对应 zh 原稿完成后恢复复用。 |
| commons | [Upload](https://commons.moegirl.org.cn/index.php?oldid=2824388) | 暂不构建 | `legacy/commons/Upload/page.wiki`；需处理 ESLint 检查。 |

### 已在中文站迁至 TemplateStyles（不再构建 Widget）

| 站内样式 | 对应原 Widget |
| --- | --- |
| [Mj/font.css](https://zh.moegirl.org.cn/Template:Mj/font.css) | `MahjongFont` |
| [NintendoIcon/font.css](https://zh.moegirl.org.cn/Template:NintendoIcon/font.css) | `NintendoFont` |
| [JuliamoFont/font.css](https://zh.moegirl.org.cn/Template:JuliamoFont/font.css) | `JuliamoFont` |
| [云图计划图标/font.css](https://zh.moegirl.org.cn/Template:云图计划图标/font.css) | `PNCicons` |
| [GenshinFont/font.css](https://zh.moegirl.org.cn/Template:GenshinFont/font.css) | `GenshinFont` |
| [Moving words/styles.css](https://zh.moegirl.org.cn/Template:Moving_words/styles.css) | `MovingWords` |
| [Sliding Doors/styles.css](https://zh.moegirl.org.cn/Template:Sliding_Doors/styles.css) | `SlidingDoors` |
| [Moe-hover/style.css](https://zh.moegirl.org.cn/Template:Moe-hover/style.css) | `Moe-hover` |
| [元宵活动页的 styles.css 子页](https://zh.moegirl.org.cn/%E8%90%8C%E5%A8%98%E7%99%BE%E7%A7%91:%E8%BF%87%E6%9C%9F%E6%B4%BB%E5%8A%A8/%E5%85%83%E5%AE%B5%E7%81%AF%E8%B0%9C%E7%8C%9C%E7%8C%9C%E7%8C%9C%282022.02%29/styles.css) | `活动2022元宵节` |

五份 `font.css` 沿用原字体文件，并按 TemplateStyles 要求使用带 `TemplateStyles ` 前缀的字体名。元宵活动的 `pointer-events: none` 通过站内解析验证后保留在原背景元素上。暂不迁至 TemplateStyles：`MissingPageSearch`（原 `404search`）、`GirlsFrontline`、`WarshipGirls`：它们影响的缺页消息或皮肤外框不在 TemplateStyles 的正文作用域内。
