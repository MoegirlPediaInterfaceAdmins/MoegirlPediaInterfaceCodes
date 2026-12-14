# Widget 迁移清单

本清单对应 2026-12-13 中文站和共享站 Widget 命名空间本次迁入页面的最新修订。原页与修订历史保留作者归属及许可；本次迁入不变更其许可。

- 能在现有构建和检查下安全拆分的微件保留独立的 JS／CSS 与说明。
- `page.wiki` 作为既有站内页面源码原样构建，不重包 Smarty、不拆内嵌 HTML，也不自动修旧脚本或调整权限。无说明的原样条目要么含非标准包裹／HTML／Smarty，要么不宜自动重编。
- `legacy/` 只保留特殊标题的源码，不进入自动构建：子页、大小写冲突或不符合现有目录命名规则的标题需单独确认部署映射。
- 本次不部署。合并前请复核两站链接、部署侧对保留原样的微件的处理，以及清单里的待办。

| 站点 | Widget | 处理 | 仓库路径 / 说明 |
| --- | --- | --- | --- |
| zh | [MissingPageSearch（原名：404search）](https://zh.moegirl.org.cn/index.php?oldid=8808769) | 原样构建 | `zh/MissingPageSearch/page.wiki`；沿用原源码。 |
| zh | [AcfunVideo](https://zh.moegirl.org.cn/index.php?oldid=8075125) | 原样保留 | `zh/AcfunVideo`  |
| zh | [Akalin](https://zh.moegirl.org.cn/index.php?oldid=8175614) | 原样保留 | `zh/Akalin`  |
| zh | [AkIndexSupplement](https://zh.moegirl.org.cn/index.php?oldid=8075148) | 原样保留 | `zh/AkIndexSupplement` 脚本需要单独处理 ESLint。 |
| zh | [Aktext](https://zh.moegirl.org.cn/index.php?oldid=8764436) | 原样保留 | `zh/Aktext` 脚本需要单独处理 ESLint。 |
| zh | [AppleMusic](https://zh.moegirl.org.cn/index.php?oldid=8396770) | 原样保留 | `zh/AppleMusic`  |
| zh | [Applybutton](https://zh.moegirl.org.cn/index.php?oldid=8792260) | 原样保留 | `zh/Applybutton` 脚本需要单独处理 ESLint。 |
| zh | [AprilFoolsDay2019](https://zh.moegirl.org.cn/index.php?title=Widget:AprilFoolsDay2019&oldid=8808337) | 原样保留 | `zh/AprilFoolsDay2019`。沿用站内更名后的微件标题和 `wgAprilFoolsDay2019` 去重标记。 |
| zh | [AprilFoolsDay2020](https://zh.moegirl.org.cn/index.php?oldid=8435021) | 原样保留 | `zh/AprilFoolsDay2020`  |
| zh | [AprilFoolsDay2021](https://zh.moegirl.org.cn/index.php?oldid=8435022) | 原样保留 | `zh/AprilFoolsDay2021`  |
| zh | [ArchiveLink](https://zh.moegirl.org.cn/index.php?oldid=8682179) | 原样保留 | `zh/ArchiveLink` 脚本需要单独处理 ESLint。 |
| zh | [BAChar](https://zh.moegirl.org.cn/index.php?oldid=8764437) | 原样保留 | `zh/BAChar` 脚本需要单独处理 ESLint。 |
| zh | [Bandcamp](https://zh.moegirl.org.cn/index.php?oldid=8396232) | 原样保留 | `zh/Bandcamp`  |
| zh | [BatchCheckUser](https://zh.moegirl.org.cn/index.php?oldid=8760755) | 原样保留 | `zh/BatchCheckUser` 脚本需要单独处理 ESLint。 |
| zh | [BatchDelete](https://zh.moegirl.org.cn/index.php?oldid=8765261) | 原样保留 | `zh/BatchDelete` 脚本需要单独处理 ESLint。 |
| zh | [BatchEdit](https://zh.moegirl.org.cn/index.php?oldid=8770980) | 保留现有库内源码 | `zh/BatchEdit`  |
| zh | [BatchMove](https://zh.moegirl.org.cn/index.php?oldid=8764440) | 原样保留 | `zh/BatchMove` 脚本需要单独处理 ESLint。 |
| zh | [BatchUndelete](https://zh.moegirl.org.cn/index.php?oldid=8766163) | 原样保留 | `zh/BatchUndelete` 脚本需要单独处理 ESLint。 |
| zh | [BatchUpload](https://zh.moegirl.org.cn/index.php?oldid=8784624) | 原样保留 | `zh/BatchUpload` 脚本需要单独处理 ESLint。 |
| zh | [BilibiliCollectorSetting](https://zh.moegirl.org.cn/index.php?oldid=8372128) | 原样保留 | `zh/BilibiliCollectorSetting`  |
| zh | [BilibiliCollectorStat](https://zh.moegirl.org.cn/index.php?oldid=8075252) | 原样保留 | `zh/BilibiliCollectorStat`  |
| zh | [BilibiliCollectorStatHistory](https://zh.moegirl.org.cn/index.php?oldid=8075255) | 原样保留 | `zh/BilibiliCollectorStatHistory` 脚本需要单独处理 ESLint、样式需要单独处理 Stylelint。 |
| zh | [BilibiliCount](https://zh.moegirl.org.cn/index.php?oldid=8668571) | 原样保留 | `zh/BilibiliCount` 脚本需要单独处理 ESLint。 |
| zh | [BilibiliCount/statCollector](https://zh.moegirl.org.cn/index.php?oldid=4939814) | 迁存，待确认部署映射 | `legacy/zh/460711.wiki` 子页面；保留原始重定向或源码。 |
| zh | [BilibiliUP](https://zh.moegirl.org.cn/index.php?oldid=8668572) | 原样保留 | `zh/BilibiliUP` 脚本需要单独处理 ESLint。 |
| zh | [BilibiliVideo](https://zh.moegirl.org.cn/index.php?oldid=8727651) | 原样保留 | `zh/BilibiliVideo`  |
| zh | [BrokenPageLink](https://zh.moegirl.org.cn/index.php?oldid=8075259) | 原样保留 | `zh/BrokenPageLink`  |
| zh | [Carousel](https://zh.moegirl.org.cn/index.php?oldid=8668573) | 原样保留 | `zh/Carousel` 脚本需要单独处理 ESLint。 |
| zh | [CatPageLink](https://zh.moegirl.org.cn/index.php?oldid=8075263) | 原样保留 | `zh/CatPageLink`  |
| zh | [Choose](https://zh.moegirl.org.cn/index.php?oldid=8062514) | 原样保留 | `zh/Choose`  |
| zh | [CloserButton](https://zh.moegirl.org.cn/index.php?oldid=1406493) | 原样保留 | `zh/CloserButton` 脚本需要单独处理 ESLint。 |
| zh | [ColorToggle](https://zh.moegirl.org.cn/index.php?oldid=588645) | 原样保留 | `zh/ColorToggle`  |
| zh | [ContributionGraph/doc](https://zh.moegirl.org.cn/index.php?oldid=2805692) | 迁存，待确认部署映射 | `legacy/zh/342242.wiki` 子页面；保留原始重定向或源码。 |
| zh | [Countdown](https://zh.moegirl.org.cn/index.php?oldid=8075270) | 原样保留 | `zh/Countdown` 脚本需要单独处理 ESLint。 |
| zh | [DeceasedPerson](https://zh.moegirl.org.cn/index.php?oldid=8075268) | 原样保留 | `zh/DeceasedPerson` 样式需要单独处理 Stylelint。 |
| zh | [Echart](https://zh.moegirl.org.cn/index.php?oldid=8075276) | 原样保留 | `zh/Echart`  |
| zh | [EditWarWarning](https://zh.moegirl.org.cn/index.php?oldid=8700653) | 原样保留 | `zh/EditWarWarning` 脚本需要单独处理 ESLint。 |
| zh | [FateCalculator](https://zh.moegirl.org.cn/index.php?oldid=8075278) | 原样保留 | `zh/FateCalculator`  |
| zh | [GadgetsPreferencesToc](https://zh.moegirl.org.cn/index.php?oldid=8375433) | 原样保留 | `zh/GadgetsPreferencesToc`  |
| zh | [GadgetsToc](https://zh.moegirl.org.cn/index.php?oldid=8375431) | 原样保留 | `zh/GadgetsToc`  |
| zh | [GHIACodeBody](https://zh.moegirl.org.cn/index.php?oldid=8075283) | 原样保留 | `zh/GHIACodeBody` 脚本需要单独处理 ESLint。 |
| zh | [GirlsFrontline](https://zh.moegirl.org.cn/index.php?oldid=8434992) | 原样保留 | `zh/GirlsFrontline`  |
| zh | [Heading](https://zh.moegirl.org.cn/index.php?oldid=4122958) | 原样保留 | `zh/Heading`  |
| zh | [HelpBox](https://zh.moegirl.org.cn/index.php?oldid=3875040) | 原样保留 | `zh/HelpBox`  |
| zh | [HideTocChildren](https://zh.moegirl.org.cn/index.php?oldid=6569512) | 原样保留 | `zh/HideTocChildren`  |
| zh | [HighBrightnessMod](https://zh.moegirl.org.cn/index.php?oldid=8076381) | 原样保留 | `zh/HighBrightnessMod` 脚本需要单独处理 ESLint。 |
| zh | [Hover](https://zh.moegirl.org.cn/index.php?oldid=8076383) | 原样保留 | `zh/Hover` 脚本需要单独处理 ESLint。 |
| zh | [Html5media](https://zh.moegirl.org.cn/index.php?oldid=7765165) | 原样保留 | `zh/Html5media`  |
| zh | [Html5mediaAudio](https://zh.moegirl.org.cn/index.php?oldid=910024) | 原样保留 | `zh/Html5mediaAudio`  |
| zh | [IfUserGroup](https://zh.moegirl.org.cn/index.php?oldid=8076405) | 原样保留 | `zh/IfUserGroup` 脚本需要单独处理 ESLint。 |
| zh | [InterfaceScriptActivities](https://zh.moegirl.org.cn/index.php?oldid=8076417) | 原样保留 | `zh/InterfaceScriptActivities` 脚本需要单独处理 ESLint。 |
| zh | [KancolleFloatingMap](https://zh.moegirl.org.cn/index.php?oldid=8076419) | 原样保留 | `zh/KancolleFloatingMap`  |
| zh | [KizunaAIFace](https://zh.moegirl.org.cn/index.php?oldid=8434994) | 原样保留 | `zh/KizunaAIFace` 脚本需要单独处理 ESLint。 |
| zh | [LargeNavbox](https://zh.moegirl.org.cn/index.php?oldid=8075343) | 原样保留 | `zh/LargeNavbox`  |
| zh | [LinkBox](https://zh.moegirl.org.cn/index.php?oldid=8076459) | 原样保留 | `zh/LinkBox`  |
| zh | [LrcPlayer](https://zh.moegirl.org.cn/index.php?oldid=8076436) | 原样保留 | `zh/LrcPlayer`  |
| zh | [MagicWordsForNonSysop](https://zh.moegirl.org.cn/index.php?oldid=8076462) | 原样保留 | `zh/MagicWordsForNonSysop`  |
| zh | [Mainpage](https://zh.moegirl.org.cn/index.php?oldid=8785270) | 原样保留 | `zh/Mainpage`  |
| zh | [Mask](https://zh.moegirl.org.cn/index.php?oldid=8396769) | 原样保留 | `zh/Mask` 脚本需要单独处理 ESLint。 |
| zh | [Mermaid](https://zh.moegirl.org.cn/index.php?oldid=8763294) | 原样保留 | `zh/Mermaid`  |
| zh | [MGP10An](https://zh.moegirl.org.cn/index.php?oldid=8420311) | 原样保留 | `zh/MGP10An`  |
| zh | [MMDPreviewer](https://zh.moegirl.org.cn/index.php?oldid=5919222) | 原样保留 | `zh/MMDPreviewer` 脚本需要单独处理 ESLint。 |
| zh | [Moegirlstats](https://zh.moegirl.org.cn/index.php?oldid=4249568) | 原样保留 | `zh/Moegirlstats`  |
| zh | [Music163](https://zh.moegirl.org.cn/index.php?oldid=8075197) | 原样保留 | `zh/Music163`  |
| zh | [MWFilter](https://zh.moegirl.org.cn/index.php?oldid=8577093) | 原样保留 | `zh/MWFilter`  |
| zh | [Nico](https://zh.moegirl.org.cn/index.php?oldid=1708008) | 原样保留 | `zh/Nico`  |
| zh | [NiconicoCount](https://zh.moegirl.org.cn/index.php?oldid=8076484) | 原样保留 | `zh/NiconicoCount` 脚本需要单独处理 ESLint。 |
| zh | [NoReferer](https://zh.moegirl.org.cn/index.php?oldid=8396218) | 原样保留 | `zh/NoReferer` 脚本需要单独处理 ESLint。 |
| zh | [NospzGothicMoe](https://zh.moegirl.org.cn/index.php?oldid=4904801) | 原样保留 | `zh/NospzGothicMoe`  |
| zh | [NoSubpage](https://zh.moegirl.org.cn/index.php?oldid=8080215) | 原样保留 | `zh/NoSubpage` 脚本需要单独处理 ESLint。 |
| zh | [PageLang](https://zh.moegirl.org.cn/index.php?oldid=8080223) | 原样保留 | `zh/PageLang` 脚本需要单独处理 ESLint。 |
| zh | [PhotransButton](https://zh.moegirl.org.cn/index.php?oldid=8080225) | 原样保留 | `zh/PhotransButton`  |
| zh | [PhotransButton2](https://zh.moegirl.org.cn/index.php?oldid=8668574) | 原样保留 | `zh/PhotransButton2`  |
| zh | [PrefixindexListTable](https://zh.moegirl.org.cn/index.php?oldid=8080228) | 原样保留 | `zh/PrefixindexListTable`  |
| zh | [QQHashRegister](https://zh.moegirl.org.cn/index.php?oldid=8420275) | 原样保留 | `zh/QQHashRegister` 脚本需要单独处理 ESLint。 |
| zh | [QQVerify](https://zh.moegirl.org.cn/index.php?oldid=8765976) | 原样保留 | `zh/QQVerify` 脚本需要单独处理 ESLint、样式需要单独处理 Stylelint。 |
| zh | [QQVideo](https://zh.moegirl.org.cn/index.php?oldid=5687384) | 迁存，待确认部署映射 | `legacy/zh/503921.wiki` 与另一标题大小写冲突。 |
| zh | [Qqvideo](https://zh.moegirl.org.cn/index.php?oldid=5687827) | 迁存，待确认部署映射 | `legacy/zh/15489.wiki` 与另一标题大小写冲突。 |
| zh | [Sina](https://zh.moegirl.org.cn/index.php?oldid=4223863) | 原样保留 | `zh/Sina`  |
| zh | [SortSubpageList](https://zh.moegirl.org.cn/index.php?oldid=2089812) | 原样保留 | `zh/SortSubpageList`  |
| zh | [Soundcloud](https://zh.moegirl.org.cn/index.php?oldid=8396226) | 原样保留 | `zh/Soundcloud`  |
| zh | [Spotify](https://zh.moegirl.org.cn/index.php?oldid=8075315) | 原样保留 | `zh/Spotify`  |
| zh | [Sprites](https://zh.moegirl.org.cn/index.php?oldid=1408761) | 原样保留 | `zh/Sprites` 脚本需要单独处理 ESLint。 |
| zh | [StringSearch](https://zh.moegirl.org.cn/index.php?oldid=7476234) | 拆分 | `zh/StringSearch`  |
| zh | [SubpageStringCounter/charmap](https://zh.moegirl.org.cn/index.php?oldid=1625246) | 迁存，待确认部署映射 | `legacy/zh/262098.wiki` 子页面；保留原始重定向或源码。 |
| zh | [TableColor](https://zh.moegirl.org.cn/index.php?oldid=8786492) | 原样保留 | `zh/TableColor`  |
| zh | [TalkPage](https://zh.moegirl.org.cn/index.php?oldid=8372896) | 原样保留 | `zh/TalkPage`  |
| zh | [TalkToc](https://zh.moegirl.org.cn/index.php?oldid=8396239) | 原样保留 | `zh/TalkToc`  |
| zh | [Teemo](https://zh.moegirl.org.cn/index.php?oldid=548752) | 原样保留 | `zh/Teemo`  |
| zh | [TemplateAsyncLoad](https://zh.moegirl.org.cn/index.php?oldid=8668575) | 原样保留 | `zh/TemplateAsyncLoad` 脚本需要单独处理 ESLint。 |
| zh | [TextToggleDisplay](https://zh.moegirl.org.cn/index.php?oldid=8075141) | 原样保留 | `zh/TextToggleDisplay`  |
| zh | [TimeSinceLastEdit](https://zh.moegirl.org.cn/index.php?oldid=8080263) | 原样保留 | `zh/TimeSinceLastEdit` 脚本需要单独处理 ESLint。 |
| zh | [Toc2Table](https://zh.moegirl.org.cn/index.php?oldid=8799428) | 保留现有库内源码 | `zh/Toc2Table`  |
| zh | [Tochide](https://zh.moegirl.org.cn/index.php?oldid=5910246) | 原样保留 | `zh/Tochide`  |
| zh | [Toggle](https://zh.moegirl.org.cn/index.php?oldid=8668577) | 原样保留 | `zh/Toggle`  |
| zh | [TopicNavBar](https://zh.moegirl.org.cn/index.php?oldid=8667905) | 原样保留 | `zh/TopicNavBar`  |
| zh | [TracklistSongLengthCalc](https://zh.moegirl.org.cn/index.php?oldid=8167354) | 原样保留 | `zh/TracklistSongLengthCalc` 脚本需要单独处理 ESLint。 |
| zh | [UserGender](https://zh.moegirl.org.cn/index.php?oldid=8080248) | 原样保留 | `zh/UserGender` 脚本需要单独处理 ESLint。 |
| zh | [UserName](https://zh.moegirl.org.cn/index.php?oldid=8429431) | 拆分 | `zh/UserName`  |
| zh | [UserStatus](https://zh.moegirl.org.cn/index.php?oldid=8080252) | 原样保留 | `zh/UserStatus` 脚本需要单独处理 ESLint。 |
| zh | [UserTalkArchive](https://zh.moegirl.org.cn/index.php?oldid=8420279) | 原样保留 | `zh/UserTalkArchive` 脚本需要单独处理 ESLint。 |
| zh | [Vimeo](https://zh.moegirl.org.cn/index.php?oldid=5689448) | 原样保留 | `zh/Vimeo`  |
| zh | [Vote](https://zh.moegirl.org.cn/index.php?oldid=8075291) | 原样保留 | `zh/Vote` 脚本需要单独处理 ESLint。 |
| zh | [WarshipGirls](https://zh.moegirl.org.cn/index.php?oldid=8435000) | 原样保留 | `zh/WarshipGirls`  |
| zh | [WatchTalkPages](https://zh.moegirl.org.cn/index.php?oldid=8372890) | 拆分 | `zh/WatchTalkPages`  |
| zh | [Wglogo](https://zh.moegirl.org.cn/index.php?oldid=8075284) | 原样保留 | `zh/Wglogo`  |
| zh | [YoukuVideo](https://zh.moegirl.org.cn/index.php?oldid=8080295) | 原样保留 | `zh/YoukuVideo`  |
| zh | [YouTube](https://zh.moegirl.org.cn/index.php?oldid=1402545) | 原样保留 | `zh/YouTube`  |
| zh | [YoutubeChannel](https://zh.moegirl.org.cn/index.php?oldid=5853034) | 原样保留 | `zh/YoutubeChannel` 脚本需要单独处理 ESLint。 |
| zh | [YoutubeCount](https://zh.moegirl.org.cn/index.php?oldid=8122577) | 原样保留 | `zh/YoutubeCount` 脚本需要单独处理 ESLint。 |
| zh | [PageTilt（原名：强迫症）](https://zh.moegirl.org.cn/index.php?oldid=8808752) | 原样构建 | `zh/PageTilt/page.wiki`；沿用原脚本和样式。 |
| zh | [CollapsibleTag（原名：折叠标签）](https://zh.moegirl.org.cn/index.php?oldid=8808766) | 原样构建 | `zh/CollapsibleTag/page.wiki`；沿用原源码。 |
| zh | [Blur（原名：视觉模糊）](https://zh.moegirl.org.cn/index.php?oldid=8808761) | 原样构建 | `zh/Blur/page.wiki`；沿用原源码。 |
| commons | [BatchDelete](https://commons.moegirl.org.cn/index.php?oldid=2806477) | 复用 zh | `commons/BatchDelete` 按迁移要求采用 zh 最新版。 |
| commons | [BatchEdit](https://commons.moegirl.org.cn/index.php?oldid=2819424) | 保留现有库内源码 | `commons/BatchEdit`  |
| commons | [BatchUndelete](https://commons.moegirl.org.cn/index.php?oldid=2811506) | 复用 zh | `commons/BatchUndelete`  |
| commons | [BatchUpload](https://commons.moegirl.org.cn/index.php?oldid=2808410) | 复用 zh | `commons/BatchUpload` 按迁移要求采用 zh 最新版。 |
| commons | [PrefixindexListTable](https://commons.moegirl.org.cn/index.php?oldid=904896) | 复用 zh | `commons/PrefixindexListTable` 按迁移要求采用 zh 最新版。 |
| commons | [Upload](https://commons.moegirl.org.cn/index.php?oldid=2824388) | 原样保留 | `commons/Upload` 脚本需要单独处理 ESLint。 |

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
