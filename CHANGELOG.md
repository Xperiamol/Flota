# Flota 更新日志

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范。

## [4.11.3] - 2027-01-01

配置步骤写得更细，照着做不容易卡住。手机版 2.7.4 同时发布，更新提示和同步记录有改进。

### Improved / 优化
- **DeepSeek、通义千问、火山引擎**：补上实名认证、充值和业务空间该怎么选。
- **OpenAI、Claude**：提前说明网络和付款方式的要求。
- **语音识别**：需要的三项信息在火山引擎的旧版控制台里，写明了怎么切换过去。
- **自定义模型**：注明 Base URL、API Key、Model 各对应哪一项，以及本机 Ollama 怎么填。
- **MCP**：配置文件为空和已有其他服务时，分别该怎么粘贴。

### Fixed / 修复
- 密钥报错时让人「重新复制一次」，而密钥只显示一次；改为先检查空格，仍不行就新建一个。

## [4.11.2] - 2027-01-01

更新可以在应用里直接下载安装，难配置的设置旁边都有了步骤说明。手机版 2.7.3 同时发布。

> 用 DeepSeek 的请更新：官方停用了旧模型名，旧版会一直报错。
>
> 应用内更新从下一版开始生效，这一版仍要在浏览器里下载。

### Added / 新增
- **应用内更新**：在 设置 → 关于 里下载，中断了能接着下，下载后会校验文件。Windows 和 Linux（AppImage）点「重启并更新」就装好；Mac 会打开安装包，拖进「应用程序」替换。
- **配置步骤**：AI、坚果云、联网搜索、语音识别、CalDAV 和 MCP 的标题旁多了「?」，点开就能边看边填；测试连接失败时会自动展开。
- **网页版**：可以部署到自己的服务器，在浏览器里使用 Flota，支持 Docker 安装。
- 源码模式里，列表按回车会接着写下一项，编号自动顺延。

### Improved / 优化
- 各家 AI 的模型列表换成现在可用的型号，默认值也一起更新。

### Fixed / 修复
- DeepSeek 停用了 deepseek-chat 等旧模型名，AI 一直报错；更新后自动换成 deepseek-flash。
- 通义千问的「获取密钥」链接已经失效。
- AI 设置里，模型有时显示成输入框，看不到可选的型号。

## [4.11.1] - 2026-12-31

专门修复云同步。坚果云同步时报 409、一直失败的问题已解决，自建 WebDAV 也修了几处。手机版 2.7.2 同时发布。

> 电脑和手机都用 Flota 同步的，请两边一起更新。更新后点一次同步即可，不用清空云端文件夹。

### Improved / 优化
- **首次同步可以接着传**：笔记多时每传 100 篇存一次进度，中途退出或被限流，下次从断开的地方继续。
- **请求太多时自动停下**：坚果云限制请求次数时，这一轮先停，之后再继续。
- 附件只在云端没有时才上传，改正文不会重传里面的图片和文件。
- 删除记录保留 180 天（原来 30 天），长时间没开的设备重新同步时，删掉的笔记不会再出现。

### Fixed / 修复
- 坚果云同步失败，提示 409：云端文件夹不存在，或需要更新已有文件时都会出现。
- 坚果云里文件超过 750 个时，只读到前面一部分。
- 云端的同步文件夹或索引文件被删后，同步一直失败；现在会自动重建，两边都改过的内容都会保留。
- 同步文件夹名含中文时，部分服务器上传失败。
- 一篇笔记的冲突没有处理，其他笔记也跟着停止同步。
- 笔记里有一张找不到的图片，整篇文字都传不上去。
- 异常关机后，一直提示同步正在进行。
- 更换服务器或账号后，还在沿用旧的同步记录。

## [4.11.0] - 2026-12-31

MCP 改为应用自带，不用再下载 104 MB 的组件；CalDAV 日历可以真正双向同步待办。这一版也把电脑版的代码从 JavaScript 换成了 TypeScript，表格转换和待办合并改用 Rust。

> 之前配置过 MCP 的，更新后请到设置里重新复制一次配置，粘贴到客户端并重启客户端。
>
> 已启用 CalDAV 并选了「双向同步」的，更新后日历里未完成的待办会出现在 Flota 里。

### Added / 新增
- **MCP 开箱即用**：Claude Desktop 等客户端直接连接 Flota，在设置里复制配置就能用。客户端可以读写笔记和待办，加锁笔记和密码箱读不到。
- **删除旧版组件**：以前下载过 MCP 组件的，设置里可以一键删除，腾出空间。
- **CalDAV 双向同步**：在日历里新建、修改或完成待办，同步后 Flota 里跟着变，反过来也一样。两边都改过同一条时，保留 Flota 里的内容。

### Improved / 优化
- Excel 和 ODS 表格转成笔记内容的速度约为原来的 3 倍（2 万行的表格从 78 毫秒降到 26 毫秒）；遇到少见的格式，自动改用原来的方式读取。
- 云同步带来新内容后，待办页立即刷新。

### Fixed / 修复
- CalDAV 选了双向同步，日历里的待办却下载不到 Flota，完成状态也没有同步。
- 导入旧版（V1）备份时提示待办已导入，实际没有写入；主题、背景等设置也没有恢复。
- macOS 上复制出来的 MCP 配置路径写错，客户端连不上。

### Notes / 注意事项
- 重复待办的完成状态暂不通过 CalDAV 同步，请在 Flota 里完成。

## [4.10.2] - 2026-12-31

修复几处会丢内容的问题：同一篇笔记两处同时改、复制笔记、待办同步。只是打开看看也会改动修改日期的问题一并修好。手机版 2.7.1 同时发布。

> 之前已经被误改的修改日期无法还原。

### Added / 新增
- **两处同时改，两份都留下**：同一篇笔记或画布在两个窗口、两台设备上同时改过，被盖掉的那份另存为「标题 · 另一处的修改」。画布只是挪动视图不算冲突。
- **表格列宽会记住**：在富文本编辑里拖过的列宽，重新打开后还在。只记在这台电脑上，密码箱里的表格不记。
- **AI 配置入口**：还没配置模型时，AI 页显示「去配置」，点一下直达设置。

### Improved / 优化
- 知识图谱：5000 篇笔记时从约 10 帧提升到 60 帧，节点也不会被弹得很远。
- 列数较多的表格按内容分配列宽，英文单词保持完整，放不下时横向滚动。
- 离开笔记页时，笔记导航窗自动关闭。
- 工具栏、设置卡片、图谱标签和 AI 输入框重新对齐，macOS 左上角的窗口按钮和第一个按钮之间留出间距。
- 用过一段时间后，会询问一次要不要去 GitHub 点 Star。

### Fixed / 修复
- 打开格式不标准的笔记、平移或缩放画布，修改日期会变成当前时间。
- 复制笔记后标签丢失；待办转成笔记时标签也没有带过去。
- 旧设备上的重复待办会盖掉新改的内容。
- 同步传到一半中断后，剩下的内容没有补传。
- 右上角的云同步按钮点不动。
- 光标停在正文里时，别处同步来的新版本不显示。
- 标注框保存后标记被转义，预览里标记和标题重复出现。
- 正文里有小于号时，后面的字没有计入字数。
- 浮窗盖在对话框上面。
- 源码编辑时，字数标签挡住最后一行。
- 关联待办改名失败时，应用关不掉。

## [4.10.1] - 2026-12-27

重做 AI 回复的显示，统一 AI 页的新建按钮，修复导出到 Obsidian 时缺少笔记和附件的问题。

> 之前用过「导出到 Obsidian」的，更新后请重新导出一次：旧版本只导出最近 50 条笔记。

### Added / 新增
- **搜索对话**：AI 页的列表顶部加了搜索框，标题和对话内容都能搜。
- **重新生成**：AI 页最后一条回复下方可以重新生成，之前只有「问 AI」小窗有。
- **在象限里直接新建**：空的象限点「添加一件」，有内容的象限把鼠标移到标题行点加号，新待办会带上这一格的重要和紧急程度。

### Improved / 优化
- AI 页的「新建」移到顶部，和笔记、待办的位置一致；连点几次只保留一条空白对话。
- AI 回复去掉气泡，文字逐字出现，工具调用合并成一行；生成中和生成完的排版相同。AI 页和「问 AI」小窗用同一套样式。
- 发送后立刻显示自己的消息。
- 四象限的标题、卡片文字和日期左右对齐，内容多的一行分到更多高度。
- 待办列表和四象限的日期写法统一，跨年的带上年份。
- 顶部的「已完成」按钮能看出是开还是关。
- 多个插件用同一个图标时，侧栏从第二个起显示名字的首字。
- 时间轴里 Flota 的卡片从表情处展开，新回复出现时自动滚到底部。

### Fixed / 修复
- 导出到 Obsidian 只包含最近 50 条笔记，画布里的图片、录音和笔记之间的链接也会丢失。
- AI 回复里的代码块和行内代码显示为空白。
- 自己发的多行消息在 AI 对话里挤成一行。
- 按北京时间，早上 8 点前到期的待办被算成前一天，提前显示为逾期。
- 时间轴里 Flota 卡片的流光画到卡片外面。
- macOS 左上角的窗口按钮和标题行没有对齐。

## [4.10.0] - 2026-12-27

时间轴里的 Flota 会读你记下的内容，给出看法、解答疑问、建议第一步，还能在晚上和每周帮你回顾。手机版 2.7.0 同时发布，修好了液态玻璃主题下的按钮动画和文字重叠。

### Added / 新增
- **记下后给看法**：在时间轴记一条，Flota 会说说判断、解答里面的疑问，或者拆出可以先做的一步；取件码、购物清单这类没什么可说的就不出声。
- **结合以前的记录**：打开后，会把最多 4 条相关旧笔记的片段和近期待办一起交给 AI，用来发现前后矛盾和时间冲突。卡片会列出参考了哪些笔记，点一下打开原文。
- **晚间回顾**：晚上 8 点起，聊聊当天记的内容。
- **每周发现**：从最近两周的记录里，找出反复提到的事。
- **建议变待办**：卡片里建议的步骤点一下就建成待办，并附上来源笔记；点「接着聊」可以带着这条内容去问 AI。

### Improved / 优化
- 时间轴的「Flota 的消息」菜单分成「主动式 AI」和「时间轴提醒」两组：前一组用你配置的 AI，后一组只在本机整理。
- 去掉节日装饰上的关闭按钮，统一在设置里开关。

### Notes / 注意事项
- 晚间回顾、每周发现和结合以前的记录默认关闭，需要先配置 AI，再到「Flota 的消息」菜单里打开。记录只会发给你自己配置的 AI 服务，上锁的笔记不会发送。

### Android 2.7.0

#### 新功能
- **主动式 AI**：AI 设置新增这一分区，包含记下后给看法、结合以前的记录、晚间回顾和每周发现，用法和电脑版一致，默认关闭。
- 时间轴卡片里建议的步骤可以直接建成待办，也可以点「接着聊」继续问。

#### 优化
- 看板右上角去掉「让 AI 做」按钮；看板没有组件时，中间仍有入口，平时在 AI 对话里说一声就能做。
- 去掉节日装饰上的关闭按钮，统一在设置里开关。之前点叉收起过的，更新后会重新出现，可以在设置里关闭。

#### 问题修复
- 液态玻璃主题下，点分段按钮时滑块底下留着一块灰色，滑块边缘有一圈硬灰边。
- 液态玻璃主题下，背后的文字透过加号菜单、输入栏和底部提示，和上面的字叠在一起。
- 按住玻璃按钮时，光斑盖住文字。

## [4.9.1] - 2026-12-27

4.9.0 的补丁版，减少写长笔记时自动保存带来的停顿。手机版 2.6.1 同时发布。

### Improved / 优化
- 自动保存长笔记时，只重新转换改动过的段落。五万字的笔记，保存时较明显的停顿从约 30 毫秒降到约 21 毫秒。

### Android 2.6.1

#### 问题修复
- 多选时，没选中的勾选框像一块灰斑，看不清，还和卡片文字叠在一起。

## [4.9.0] - 2026-12-27

笔记可以直接分享成图片或文字；AI 说的话移到时间轴左边，每类提示都能单独调频率；窗口顶部并成一行，英文界面补全。同时重写了列表多选，把同步判断、文档解析、搜索索引等繁重计算移到 Rust 或后台进行。手机版 2.6.0 同时发布。

### Added / 新增
- **分享笔记**：在编辑器或列表的笔记菜单里复制为图片、复制文字，macOS 上还可以调用系统分享。图片可选是否带标题和日期；笔记太长时按段落分成几张。上锁的笔记要先解锁。
- **提示频率**：时间轴里的今日待办、待跟进、每周小结和 AI 回复，可以分别设为正常、少一点或关闭，也可以选「今天先收起」。待办和待跟进提示连续几次没理会，会自动减少。
- **Flota 的表情**：会思考、担心、庆祝，点一下有反应。它说的话显示在时间轴左边，带渐变描边，和你自己的记录分开。
- **首页问候**：根据当天的待办和笔记给出一句话和几个可以直接问 AI 的问题。默认在本机生成；在 AI 设置里打开「AI 问候」后，改由你配置的模型来写。
- **按意思找笔记**：开启笔记检索索引并装好向量模型后，笔记搜索结果下方会多出「意思相近」一组，没写到关键词的笔记也能找到。AI 查找笔记时同样会用到。
- **记忆的来源和历史**：长期记忆可以查看来自哪条笔记或对话、改过哪些版本；误删的记忆 30 天内可以恢复。
- **记住上次的状态**：侧栏收起、日历显示的内容会保留到下次打开。待办视图、已完成事项和笔记筛选条件也可以在设置里改为记住上次，或固定成某个默认值。
- **日历**：一天的事项放不下时显示「还有 N 项」，点开列出全部。

### Improved / 优化
- 标题栏和工具栏并成一行，侧栏、列表和正文用同一种玻璃材质，顶边对齐；排序和筛选合成一个按钮；设置项按卡片分组，搜索框移到侧栏。
- 选中项的高亮会滑动到新位置，分段按钮和导航一致。
- 界面、系统菜单、托盘、对话框、通知和大部分报错都有了英文。
- 5000 篇笔记时，刷新笔记列表从约 28 毫秒降到 1 毫秒以内；待办、双链和待跟进事项只整理一次，首页、日历和时间轴打开更快。
- 保存长笔记时只重绘改动的那一行，不重绘整个窗口。
- PPT 导入约快 6 倍，ODT / ODP 约快 10 倍；Obsidian 笔记分批解析，网页剪藏在后台线程处理。
- 占用内存更少：笔记正文和画布内容用到时才读取。

### Fixed / 修复
- 列表多选选中看不见的笔记、数量对不上。现在支持 Cmd / Ctrl 点选、Shift 连选，按住勾选框上下拖动可以连续选择，拖到边缘自动滚动。
- 导入 CSV 时，正文带换行的笔记被拆成好几条；从 Obsidian 导入丢失画布和标签。
- 云端同步索引里有一条损坏，整次同步就中断。
- 每次修改笔记，都会在本机的变更记录里多留一份正文（旧的副本更新后会清除）。
- 后台刷新时，正在看的搜索结果变回全部笔记。
- 深色模式下，部分主题色文字和彩色标签看不清。
- 没有保存过视图位置的画布，打开后内容不在中间。
- 每周小结把内置的使用指南也算进去。
- 顶部提示挡住标题栏按钮。

### Notes / 注意事项
- 选择 English 后，WebDAV 服务器返回的连接错误和少数底层报错仍是中文。
- 分享为图片时，图片在本机生成，不经过服务器。

### Android 2.6.0

#### 新功能
- **时间轴里的 Flota**：显示在左边，有多种表情。会列出今天要处理的待办、笔记里提到要做的事和每周小结；配置 AI 并打开回复后，会对值得回应的记录说一句，比如两件事时间冲突。
- **提示频率**：长按提示可以少来一点、关闭这类或今天先收起，AI 设置里也能逐类调整。
- **分享笔记**：以图片、文字或 Markdown 文件分享，也可以把图片存到相册；支持一次分享多篇。
- **滑动多选**：长按后不松手拖动，连续选中，拖到边缘自动滚动。
- **记住折叠状态**：时间轴的置顶和未来项收起后，下次打开保持收起；也可以在设置里固定为展开或收起。
- **记忆**：新增记忆页，可以查看来源和历史，忘记后 30 天内可恢复。
- **搜索排序**：标题命中的排最前，其次是正文、标签和录音转写；画布只按里面的文字匹配。
- 纸感主题换上自带的衬线字体。

#### 问题修复
- 置顶收起后，每次打开应用又变回展开。
- 一篇笔记或画布超过 2 MB，整个笔记列表都打不开。
- 两台设备都改过同一张画布或标题，同步后只剩一边的内容。
- 云端同步索引里有一条损坏，整次同步就中断。
- 在笔记、时间轴和待办之间滑动时卡顿。

## [4.8.0] - 2026-12-25

密码箱从弹窗改成了独立页面，时间轴和首页开始列出今天和最近没办完的事。同时修复了打字后马上关窗、两台设备分别改标题和标签时丢内容的问题，以及长待办列表、大画布卡住窗口的问题。手机版 2.5.0 同时发布。

### Added / 新增
- **密码箱改为独立页面**：可以搜索条目、用带格式栏的编辑器写作、自动加密保存，也能删除条目或移出为普通笔记。切换窗口时保持打开；空闲 5 分钟、窗口隐藏 1 分钟或手动点击后上锁。原有内容照常打开。密码箱内不提供图片、附件、AI 和待办功能，避免明文写到外面。
- **时间轴里的「Flota」消息**：列出今天要处理的待办，可以直接勾选完成；每周一给出上周写了多少笔记、完成了多少待办。在本机统计，不调用 AI，可在时间轴顶部分别关闭。
- **首页列出没办完的事**：从最近的笔记里找出日期、快递取件码、开票和抢购时间，不用自己翻旧笔记。
- **AI 改动可以撤销**：在对话里确认让 AI 新建或修改笔记、待办后，点撤销即可退回原样。
- **待办右键改期**：直接改到今天、明天或下周一。
- **笔记检索索引**（在设置中开启）：AI 查找笔记时按关键词匹配度排序，范围包括录音转写和画布里的文字。
- **Windows 安装时可以选文件夹**：如果选了一个放着其他文件的文件夹，会在里面新建 `Flota` 子目录，避免卸载时误删。
- **圣诞装饰**：节日期间显示在输入框上，点旁边的关闭按钮即可关掉。

### Improved / 优化
- 待办很多时，打开待办页、日历月份和时间轴更快：长列表改为分批显示。
- 大画布自动保存时可以继续编辑；切到别的画布再回来，停在原来的缩放和位置。
- 分栏写长笔记时，右侧预览只更新改动的段落，两侧同步滚动。
- 待办输入框按回车直接新建；删除笔记或待办立即生效并可撤销；删除 AI 对话前先确认。
- 导出数据、打包和解压备份放到后台进行，期间界面可以照常操作。
- 闲置时占用的内存更少：语义记忆模型改在独立进程运行，空闲后退出；窗口藏到托盘一段时间后释放内存，再打开时回到原位置。
- 启动时加载的代码更少，安装包去掉了其他系统的原生文件。
- 新手引导页重新设计，支持键盘翻页；切换视图和打开弹窗增加过渡动画。

### Fixed / 修复
- 打字后马上关窗、退出或同步时，最后敲的几个字可能丢失。
- 两台设备分别改同一篇笔记的标题和标签，同步后丢掉一边的改动；笔记上传途中改的标题和标签被旧内容顶回去。
- 多设备同步重复待办时覆盖掉另一台的完成记录；下一次日期偏离原定周期。
- 损坏的备份包在恢复时破坏现有附件（改为先解压到旁边检查，通过后才替换）。
- 上锁和回收站里的笔记会进入 AI 对话与搜索、长期记忆、小组件、插件和 MCP；本地数据库里留着一份含正文的旧搜索表（已删除）。
- 中文 macOS 上界面中英混杂。更新时会把误记下的英文设置纠正一次，想用英文可以在设置里重新选。
- 深色模式下画布发灰；选中图形后菜单和素材库按钮往下跳；画布配色与应用不一致；默认菜单里带着外部社交链接。
- 安装版里本机 MCP 接口启动失败（安装包漏了一个依赖）。
- 命令面板用中文输入法时，按回车上屏会直接执行当前命令。
- 快速输入小窗写完关闭后，主列表要过一会儿才显示；什么都没写也会留下一篇空笔记。
- 桌面上有空白小组件时云同步中断。
- 四象限卡片缺少截止日期和右键菜单。
- 日历里的待办标题过早截断；时间轴上只设了日期的待办显示出钟点；待办关联无标题笔记时链接处一片空白。

### Notes / 注意事项
- 中文以外的界面翻译还不完整，选择 English 后大部分功能仍显示中文。

### Android 2.5.0

#### 新功能
- **一键闪记**：截下当前屏幕，取件码、账单、时间、电话和链接自动归类。开启无障碍截屏权限后可省去每次确认。
- **记录入口**：长按桌面图标记笔记、建待办、录音；其他应用里选中文字可直接存进来；分享截图或写下带时间的速记，会提示转成待办。
- **回看与查找**：笔记预览下方列出相关旧笔记，日记页翻出以前的一篇；搜索框有了最近搜索和标签；待办页列出近期笔记里没办完的事，新建待办可快捷选日期。
- **私密空间**：新增搜索，支持多选移出和删除。空间内关闭 AI、图片、录音和待办引用。
- **外观**：纸感主题和圣诞模式；按压反馈改为贴合控件的圆角矩形。
- **防改包**：被他人改包重签的安装包会拒绝运行，请从官网下载。

#### 问题修复
- 私密空间切到后台时，刚打的字丢失。
- 手机改一项设置，同步时把电脑版的其他设置覆盖回旧值。
- 图片上传失败后没有重试，其他设备看不到图。
- 损坏或无关的备份包在恢复时毁掉现有数据；备份漏掉刚写下的内容。
- 重复待办跨天判断错误。
- 上锁笔记的内容出现在桌面小组件和通知里。
- 桌面上有空白小组件时数据同步中断。
- 卡片摘要吞掉下划线、加号、等号和方括号。

## [4.7.1] - 2026-12-19

### Added / 新增
- 录音转写支持分段回听，点击时间点即可定位。搜索和 AI 助手可以查找转写内容。
- 同步笔记和附件时，新转写及时间点可与 Android 2.4.6 互通。旧笔记仍可正常播放。
- macOS 可从本地图片菜单离线识字并插入笔记。

### Improved / 优化与修复
- 编辑和预览共用录音播放器，统一进度条、倍速、转写和待办操作。
- 优化浏览器剪藏扩展对短文、图集和延迟加载图片的提取。

## [4.7.0] - 2026-12-16

### Added / 新增
- 侧边栏新增本机「隐私空间」。普通 Markdown 笔记可「移入密码箱」，移出时先恢复普通笔记；旧版单独上锁的笔记仍可解锁。
- 可选启用或更换恢复码，忘记本机密码时可用恢复码重设，保留原有笔记。恢复码不上传，请单独妥善保存。
- 支持与安卓手动交换 `.flota-vault` 加密文件；这不是云同步，两个设备的密码和恢复码各自独立。
- AI 联网搜索设置新增 DeepSeek；导出到 Obsidian 时可在本地生成 Git 快照，不会自动推送。

### Improved / 优化与修复
- 改善与安卓的 WebDAV 冲突兼容：可使用本机、使用云端，或保留两份；取消时保留双方内容，重试不会重复写入历史。历史版本保存在各自设备。
- 改善同步校验以及待办、录音等数据的双端兼容，降低异常下载或并发编辑覆盖内容的风险。
- 离线语音和本地记忆模型下载增加断点续传、完整性检查以及镜像回退；改善设置中的下载和错误提示。

### Notes / 注意事项
- 移入密码箱不会抹除已上传的 WebDAV 旧正文、原附件或既有备份。真实坚果云限流和 DeepSeek 真实账号联网仍未验收。

## [4.6.7] - 2026-11-28

### Fixed / 修复
- 修复云端同步索引会"丢失"的根本原因：部分 WebDAV 服务端（实测 flota.cn）在上传中途断开时会直接删除目标文件。索引、待办、设置等共享文件现在先写临时文件再 MOVE 覆盖，中断只留下临时文件，目标文件始终完整；不支持 MOVE 的服务端自动回退为直接写入。
- 上传超时按文件大小放宽（索引、待办这类百 KB 文件在慢速上行不再被固定 30 秒切断），远端 JSON 改为紧凑格式（索引体积约减少三分之一）。
- 修复云端索引缺失时，恢复流程因已删除笔记的云端旧正文与墓碑指纹不一致而反复报"与待提交快照不同"的问题：已同步的删除标记不再校验云端正文，新删除的笔记接受上一次同步的正文。
- 修复云端索引缺失、且云端已有待办或设置时，初始化因要求两端完全一致而反复报"已有待办与本地不同"的问题：现在按逐条时间戳合并后再重建索引，与正常同步规则一致。

## [4.6.6] - 2026-11-21

### Fixed / 修复
- WebDAV 上传中断后，如果云端同步索引缺失，电脑版会核对已上传的数据，确认一致后恢复索引并继续同步。

## [4.6.5] - 2026-11-13

### Fixed / 修复
- 修复桌面卡片在页面缩放后，拖动时尺寸持续变大或缩小的问题。
- 修复开启玻璃效果时，卡片边角出现白块、边缘重影的问题。
- 修复桌面卡片外观面板透出底下文字的问题，改善玻璃模式下的文字对比度。
- 修正 macOS Intel 安装包的运行时架构，发布时分别在对应架构上构建和检查。

### Improved / 优化
- 支持的 macOS 使用原生液态玻璃；旧版 macOS 和 Windows 保留系统毛玻璃效果，原生模块不可用时自动回退。

## [4.6.4] - 2026-11-12

### Fixed / 修复
- 修复电脑版打开 Markdown 文件时，相对路径引用显示为原文、无法点击的问题。现在会按 Markdown 文件所在目录打开引用的 PDF 等本地文件。
- 本地引用打开失败时显示具体错误提示。

## [4.6.3] - 2026-11-10

### Changed / 更新内容
- docs: changelog for 4.6.3
- feat(settings): "连接手机" and "桌面卡片" get their own settings pages, plus plainer wording
- fix(widgets): buttons on click-through desktop cards are clickable again, and the first click lands
- fix(documents): PDFs open on Windows again - pdf.js requires the CMap and standard-font directory URLs to end with '/', but Windows paths ended with '\'; pass forward-slash directory URLs and read the files back through native paths (so files inside app.asar still load)


## [4.6.3] - 2026-11-10

### Added / 新增
- 设置里新增「连接手机」：先扫码下载手机版，再用手机版扫码连接这台电脑。可以勾选要带过去的内容：同步账号、AI 设置、语音转文字，不用在手机上重新填写。
- 设置里新增「桌面卡片」：查看和移除桌面上的卡片，调整不透明度、大小、背景模糊和点击穿透。

### Improved / 优化与修复
- 修复点击穿透时卡片上的按钮、勾选框点不了的问题；别的应用在前台时，点桌面卡片的按钮也是一下就生效。
- 修复 Windows 上打开部分 PDF 提示「无法打开这个文件」的问题。
- 网页剪藏安装指引、连接手机等处的文字更简洁。

## [4.6.2] - 2026-11-10

### Changed / 更新内容
- docs: changelog for 4.6.2
- feat(sync): "connect phone" QR code carries the sync account (optionally AI settings) to Flota for Android


## [4.6.1] - 2026-11-09

### Changed / 更新内容
- docs: changelog for 4.6.1
- feat(clipper): collapsible step-by-step install guide for the browser extension
- feat(widgets): desktop cards are translucent with optional blur, smaller, adjustable, and stay put on "show desktop"


## [4.6.2] - 2026-11-10

### Added / 新增
- 连接手机：设置 → 云同步 最上面点「显示二维码」，用手机版 Flota 扫一下，同步账号就自动填好，不用再输入地址和密码；可以勾选同时带上 AI 设置。二维码默认模糊、点开后一分钟自动隐藏，里面含同步密码，请不要截图转发。

## [4.6.1] - 2026-11-10

### Added / 新增
- 桌面卡片外观可调：不透明度、大小、背后高斯模糊（macOS 毛玻璃 / Windows 11 亚克力），所有桌面卡片一起生效；在卡片右上角的调节按钮或 设置 → 通用 里修改。
- 关闭背景模糊后可以开启「点击穿透」：卡片只显示不挡鼠标，顶部细条仍可拖动和设置。
- 桌面卡片新增拖动把手，按住即可移动位置。
- 网页剪藏的扩展安装改为分步指引：自动找到电脑上的 Chrome、Edge 等浏览器，一键打开扩展页并复制好扩展文件夹位置；配对成功后自动收起，需要时可再展开。

### Improved / 优化与修复
- 桌面卡片默认更小、更紧凑，按钮只在鼠标移上去时出现，不再出现多余的滚动条。
- 点「显示桌面」（Win+D、任务栏右下角、macOS 点墙纸）时，贴在桌面的卡片不再被收起。
- 剪藏扩展放到用户目录里，macOS 的文件选择框能直接选中，Flota 升级时扩展自动更新。

## [4.6.0] - 2026-11-09

### Added / 新增
- AI 直接动手做：画布、组件、长文都由对话里的 AI 自己写出内容，提交前先实际渲染或在沙箱里预跑，发现问题自己改好再交给你确认；开启图片理解时，AI 还会看着画布的实际效果调整。
- 画布新增 6 种可编辑的图形：关键数字、进度条、图表（柱状 / 折线 / 环形）、时间线、引用、步骤条；所有带底框的图形都能调圆角。
- 长文写作改为由 AI 分段直接写正文，写完出一张「保存为笔记」的确认卡，长文不再因单次输出长度被截断。
- 定时任务：在对话里说「每天早上 8 点帮我整理今天的待办」，AI 会到点自己完成并发通知，点开就能看结果；在 设置 → AI → 定时任务 里查看和取消。
- 固定到桌面：首页的卡片（今日待办、快速记录、专注时长等）和组件都能放到桌面上，记住位置和大小，启动时自动放回（设置 → 通用 → 启动 可关闭）。默认贴在桌面，也可以置顶；卡片右上角的「…」或右键菜单里都能找到。
- 支持 Anthropic 接口格式：自定义服务商可选择 Anthropic 格式（适合 Claude 中转站），也新增了 Anthropic 官方服务商。
- 设置里可以关闭「允许 AI 绘制 SVG」，关闭后 AI 只用可编辑的图形和文字。

### Improved / 优化与修复
- 温度参数默认不再发送，只接受默认温度的模型（如部分新模型）不会再报错；需要时可在高级设置里打开。
- 所有执行中的确认卡都可以停止。
- 模型不支持图片时自动去掉图片重试，不再整轮失败。
- 画布排版：分组和容器按指定宽度排列，中文不再以标点开头，连线改为直角折线，圆形不再被拉成椭圆，环形图中心文字不再溢出。
- SVG 源码编辑窗口的预览固定居中，不再随源码一起滚动。
- 「AI 转画布」改用同样的方式生成，同样经过渲染检查；移除了旧的画布和组件生成流程。

## [4.5.4] - 2026-11-07

### Improved / 优化与修复
- 缩小窗口时，笔记列表会自动限宽，为正文保留空间；窄窗口下改为可展开的浮层，放大后恢复原来的列表宽度。支持点击外部或按 Escape 收起浮层。
- 重写中英文 README，突出 AI 工作流与可管理的长期记忆：记住偏好、按需查阅笔记、规划待办，并在确认后执行改动；补充真实界面截图、隐私和开发入口。
- 新增 FlashNote 怀旧档案，保留旧截图和当年的 README 原文。

## [4.5.3] - 2026-11-06

### Improved / 优化与修复
- 修复没有截止日期的「每天」等重复待办点「时间」没有反应、无法设置时间的问题；选了时间后日期从今天开始算。
- 日期和时间选择弹层每次打开都显示当前值，不再停留在第一次打开时的值。

## [4.5.2] - 2026-11-06

### Added / 新增
- 笔记里的任务可以一键「加入待办」：这一行和待办页里的那条是同一件事，勾选、改名两边同步；删掉这一行只取消关联，待办保留。笔记「更多」菜单可把未完成的任务一次全部加入待办。
- 工具栏的「任务」按钮合并了任务列表、引用待办和待办清单；源码模式的预览也能显示并勾选任务。
- 知识图谱重做：关联来自双链、插入的笔记 / 画布链接和相同的标签；单击节点查看摘要和关联，双击打开；可只看当前笔记周围；笔记「更多」菜单新增「在图谱中查看」。
- 时间轴：按天跳转、记录详情中直接编辑、整理标签、转为待办（可撤销）、合并一天的记录；`[关联画布]` 等应用内链接显示为可点击的标签。

### Improved / 优化与修复
- AI 对话改用新的对话引擎：工具调用、续写和确认卡更稳定；对话在主进程里保存完整记录，多个窗口同时打开同一对话保持一致。待确认的操作可以直接回复「好的」确认。
- 界面统一：视图切换统一为同一种分段控件并居中放在顶部栏；菜单、弹出框、浮窗使用同一套玻璃材质；圆角统一为 8 / 12 / 16 三档；勾选框、单选框、滑块全应用同一外观。
- 首页：没设名字时问候语不再显示「用户」；今天到期但已过时间的待办只算逾期，「今日待办」卡片把逾期单独分组，与副标题一致。
- 插件商店：内置插件改为中文名并标注「内置」，启用状态改用开关，卸载收进「…」菜单。
- 笔记列表右键「转换为待办」改为「新建关联待办」，不再删除原笔记。
- 编辑器工具栏中行内公式 / 独立公式、任务列表 / 引用待办、链接 / 双链改用可区分的图标。
- 任务列表保存时不再在每项之间插入空行。
- 修复时间轴附件提示「非法的附件路径」、永久删除笔记时报错、切换笔记时后台保存失败没有提示（现在可重试）等问题；主进程文件读写改为异步，减少卡顿。

## [4.5.1] - 2026-10-29

### Added / 新增
- 待办详情支持富文本、粘贴与插入本地图片，并可关联已有或新建笔记。
- 笔记可嵌入单条待办或动态清单，按当前笔记、标签或全部待办展示，直接更新原始待办。
- AI 可从来源笔记创建关联待办，并在确认后把清单插入笔记。

### Improved / 优化与修复
- 关联待办移入笔记详情，详情图标以小红点提示；相关任务去重，保留失效引用提示。
- 待办属性压缩为两行，“重要 / 紧急”靠左成组，标签使用剩余空间；统一日期与时间控件样式。
- 优化删除笔记时的退场与列表收拢动画，并优先选中相邻笔记；尊重系统减少动态效果设置。
- 修复标签建议接口重复包装导致的 `.filter is not a function`，兼容自定义建议返回值并过滤无效标签。
- 待办图片纳入同步与清理保护，完善独立窗口、保存前图片上传等待及跨设备引用处理。

## [4.5.0] - 2026-10-29

### Added / 新增
- 首次使用引导，介绍 AI、画布及隐藏模式等入口；设置支持搜索。
- AI 快速开始支持自定义 prompt 快捷方式；工具按技能渐进加载，并支持读取笔记全文和调整常用设置。
- 笔记历史版本（默认关闭）、多 WebDAV 网盘备份和本地离线语音识别。
- 新增材质纹理，完善圣诞模式的装饰与交互彩蛋。

### Improved / 优化与修复
- AI 按场景读取上下文，减少无关笔记、待办和记忆注入；降低自动记忆更新频率。
- 完善长输出续写、多步工具调用、上下文压缩、取消及待确认动作状态。
- 画布支持保留元素身份的局部修改、补充节点与连线重排；修复 Mermaid 子图兼容及只读 API 崩溃。
- 优化快捷键设置、浮窗按钮与焦点交互；加强同步冲突、附件和历史备份完整性检查。

## [4.4.0] - 2026-10-12

### Changed / 更新内容
- feat(ai): AI changes only the parts of a note it needs to, shows a before/after preview, never overwrites what you typed meanwhile, and offers 2-3 design directions to pick from when making a widget
- feat(widgets): widgets can fetch from the web after you allow it, send reminders and notifications even when closed, import and export files, and read other widgets' data; long widgets no longer fail on output length and edits keep the code they don't touch


## [4.3.2] - 2026-10-12

### Changed / 更新内容
- fix(mac): no more keychain password prompt after every install - secrets are encrypted with a key kept in the app's own data folder, and existing ones move over once


## [4.3.1] - 2026-10-12

### Changed / 更新内容
- fix(sync): sync works again with self-hosted WebDAV servers that don't return a strong ETag (such as dufs behind nginx), and changes made by another device during a sync are still never overwritten


## [4.3.0] - 2026-10-11

### Changed / 更新内容
- feat(import): open and import Word, WPS, Excel, PowerPoint, PDF, EPUB, RTF and web pages as notes, web pages keep only the article, and unsaved edits to opened files survive a crash
- feat(ai): AI knows which page you are on instead of assuming the last note is open, AI whiteboards and widgets can be stopped and retried, and whiteboard edits keep the rest of the drawing intact
- feat(about): open source licenses list every bundled component with its full license text, generated on each build
- fix(sync): settings and todos no longer bounce between phone and computer on every sync, an interrupted or crashed sync recovers on its own, and another device's newer cloud data is never silently overwritten
- fix(editor): note and whiteboard edits are saved safely before closing, syncing or converting, a failed conversion keeps the original, and images are never lost on save
- fix(ui): closing windows and quitting wait for unsaved edits, menus and popovers release focus cleanly, and file associations cover the new document formats


## [4.2.2] - 2026-10-05

### Changed / 更新内容
- fix(i18n): default to English unless the system language is Chinese
- chore: release v4.2.1
- fix(backup): local backup and restore work again, and exporting to an existing Obsidian vault no longer overwrites its notes
- fix(sync): another device's edits are no longer reverted by this computer, deleted notes stay deleted, and in-use images are no longer cleaned up
- fix(editor): synced changes show up in the open note and whiteboard instead of being overwritten by the old version, and formatting survives reopening
- fix(ui): the left sidebar scrolls when there are too many icons instead of running off the window
- chore: release v4.2.0
- chore(sync): shorter wording in the WebDAV sync settings
- feat(settings): redesigned memory page - activity heatmap, memory breakdown, editable memory list, and a downloadable multilingual model for much better Chinese matching
- feat(memory): after each chat Flota remembers your preferences, background and recent plans on its own, with a notice under the reply and one-click undo
- fix(memory): memory works again when the image library fails to load, Chinese facts like "likes coffee" and "likes running" are no longer merged into one, note and todo memories follow edits and deletions, and chat now draws on your preferences and recent context
- feat(sync): self-hosted WebDAV servers work as well as Nutstore - pick the server in setup, switch server or account from settings, and syncing to your own server is no longer slowed by Nutstore's rate limits
- chore: add copy/paste and frosted-glass fixes to the 4.1.3 changelog
- fix(ui): the bookmarks window and the selection AI panel use the same frosted glass as the AI mini window
- fix(editor): cleaner copy and paste between notes and other apps
- chore: release v4.1.3
- chore: list @tiptap/extension-hard-break in package-lock root dependencies
- fix(editor): single line breaks survive editing in rich-text mode instead of being merged into one line
- test(editor): regressions for [[link]] garbage and literal <tag> text lost on reload
- fix(editor): text like <div> or <think> typed in a note is no longer deleted after reopening and editing it
- fix(editor): notes with several [[links]] in one paragraph no longer turn into "function () { [native code] }" garbage when edited
- fix(obsidian): images in imported Obsidian notes are copied into Flota instead of being left as broken links
- feat(import): imported notes keep the file's original date instead of all landing on today
- fix(notes): switching notes right after typing (e.g. clicking a [[link]]) no longer overwrites the previous note with the new note's title and content
- chore: release v4.1.2
- fix(editor): pressing Enter to pick an IME candidate in a link field no longer saves the link early
- fix(editor): Tab works again in notes - it indents list items (Shift+Tab outdents) and inserts spaces elsewhere; in source mode the title no longer swallows Tab or Ctrl+B
- chore: release v4.1.1
- fix(trash): the trash list matches the note list and no longer overflows; Restore all and Empty trash moved to the toolbar
- perf(notes): the note list stays fast with hundreds of notes - opening the notes page, selecting a note, searching and typing no longer stall
- feat(ui): frosted-glass AI panel, smoother panel dragging, and a new pick-up animation when dragging notes and todos out of the list
- feat(widgets): home cards can have one-tap actions like check-in, every widget size is tested before saving, and AI has more design freedom
- fix(ai): when the assistant claims a confirmation card but never created one, it now retries and the card appears
- fix: CVE-2026-39244 security vulnerability
- docs: privacy policy for the Microsoft Store listing
- build(windows): Store identity for Flota Notes; build the AppX from win-unpacked in its own step
- ci(windows): read the Store display name from MS_STORE_DISPLAY_NAME
- feat(windows): Microsoft Store (AppX) package
- chore: release v4.1.0
- feat: redesigned trash with auto-empty, page names in the title bar, new home cards and consistent glass on wallpapers
- feat(settings): regrouped settings with Notes & Files and Todos pages, .txt/.log support, redesigned switches and auto-check for updates on launch
- fix(notes): filters and search missed notes older than the latest 50; redesigned filter panel
- feat(focus): pausing saves your focus time, and running sessions autosave every minute
- feat(calendar): notes view shows what you wrote and edited each day; change a note's creation date by dragging it or from the info panel
- feat(ai): live progress on running actions, one-click AI button in the title bar and a new AI settings page
- feat(installer): Apple-style DMG window and Windows installer artwork
- feat(clipper): tags replace categories in the web clipper, with a tag editor in the extension
- chore: release v4.0.2
- feat: open files in separate windows with copy, edit-and-save and a context menu
- fix(ai): clearer input box in the AI mini window
- fix(widgets): runtime assets 404 on Windows, so preset widgets failed to load
- chore: release v4.0.1
- fix: correct electron file associations
- chore: release v4.0.0
- feat(ui): home page with cards, floating-island layout, liquid glass and a quieter visual style
- feat(widgets): widget runtime, widget store, AI-generated widgets, note embeds and sync
- feat(clipper): Chrome web clipper extension that saves pages into Flota
- chore: release v3.10.0
- fix(mcp): missing dialog import crashed install-complete/error handlers
- fix(plugin): knowledge graph dimming, auto-fit, and small-graph labels
- fix(whiteboard): keep Mermaid diagrams vector instead of rasterizing
- fix(ui): dark-mode contrast, filter panel, buttons, and bookmarks
- perf: stop several always-mounted components subscribing to the whole store
- fix: strip full markdown syntax from note-list and timeline preview text
- fix: replace native alert/confirm/prompt with in-app dialogs
- feat(timeline): paste or drop images and files into the composer
- feat: open external files read-only, add a native macOS app menu
- feat(ai): dynamic action cards, live note refresh, fix AI silently disabling
- feat(calendar): drag todos onto a date to reschedule, with a live hint
- fix(todo): correct all-day todo handling across timezone conversion and queries


## [4.2.1] - 2026-10-04

### Changed / 更新内容
- fix(backup): local backup and restore work again, and exporting to an existing Obsidian vault no longer overwrites its notes
- fix(sync): another device's edits are no longer reverted by this computer, deleted notes stay deleted, and in-use images are no longer cleaned up
- fix(editor): synced changes show up in the open note and whiteboard instead of being overwritten by the old version, and formatting survives reopening
- fix(ui): the left sidebar scrolls when there are too many icons instead of running off the window


## [4.2.0] - 2026-10-01

### Changed / 更新内容
- chore(sync): shorter wording in the WebDAV sync settings
- feat(settings): redesigned memory page - activity heatmap, memory breakdown, editable memory list, and a downloadable multilingual model for much better Chinese matching
- feat(memory): after each chat Flota remembers your preferences, background and recent plans on its own, with a notice under the reply and one-click undo
- fix(memory): memory works again when the image library fails to load, Chinese facts like "likes coffee" and "likes running" are no longer merged into one, note and todo memories follow edits and deletions, and chat now draws on your preferences and recent context
- feat(sync): self-hosted WebDAV servers work as well as Nutstore - pick the server in setup, switch server or account from settings, and syncing to your own server is no longer slowed by Nutstore's rate limits


## [4.1.3] - 2026-09-30

### Changed / 更新内容
- fix(ui): the bookmarks window and the selection AI panel use the same frosted glass as the AI mini window
- fix(editor): cleaner copy and paste between notes and other apps
- chore: list @tiptap/extension-hard-break in package-lock root dependencies
- fix(editor): single line breaks survive editing in rich-text mode instead of being merged into one line
- test(editor): regressions for [[link]] garbage and literal <tag> text lost on reload
- fix(editor): text like <div> or <think> typed in a note is no longer deleted after reopening and editing it
- fix(editor): notes with several [[links]] in one paragraph no longer turn into "function () { [native code] }" garbage when edited
- fix(obsidian): images in imported Obsidian notes are copied into Flota instead of being left as broken links
- feat(import): imported notes keep the file's original date instead of all landing on today
- fix(notes): switching notes right after typing (e.g. clicking a [[link]]) no longer overwrites the previous note with the new note's title and content
- fix: CVE-2026-39244 security vulnerability


## [4.1.2] - 2026-09-28

### Changed / 更新内容
- fix(editor): pressing Enter to pick an IME candidate in a link field no longer saves the link early
- fix(editor): Tab works again in notes - it indents list items (Shift+Tab outdents) and inserts spaces elsewhere; in source mode the title no longer swallows Tab or Ctrl+B


## [4.1.1] - 2026-09-28

### Changed / 更新内容
- fix(trash): the trash list matches the note list and no longer overflows; Restore all and Empty trash moved to the toolbar
- perf(notes): the note list stays fast with hundreds of notes - opening the notes page, selecting a note, searching and typing no longer stall
- feat(ui): frosted-glass AI panel, smoother panel dragging, and a new pick-up animation when dragging notes and todos out of the list
- feat(widgets): home cards can have one-tap actions like check-in, every widget size is tested before saving, and AI has more design freedom
- fix(ai): when the assistant claims a confirmation card but never created one, it now retries and the card appears
- docs: privacy policy for the Microsoft Store listing
- build(windows): Store identity for Flota Notes; build the AppX from win-unpacked in its own step
- ci(windows): read the Store display name from MS_STORE_DISPLAY_NAME
- feat(windows): Microsoft Store (AppX) package


## [4.1.0] - 2026-09-28

### Changed / 更新内容
- feat: redesigned trash with auto-empty, page names in the title bar, new home cards and consistent glass on wallpapers
- feat(settings): regrouped settings with Notes & Files and Todos pages, .txt/.log support, redesigned switches and auto-check for updates on launch
- fix(notes): filters and search missed notes older than the latest 50; redesigned filter panel
- feat(focus): pausing saves your focus time, and running sessions autosave every minute
- feat(calendar): notes view shows what you wrote and edited each day; change a note's creation date by dragging it or from the info panel
- feat(ai): live progress on running actions, one-click AI button in the title bar and a new AI settings page
- feat(installer): Apple-style DMG window and Windows installer artwork
- feat(clipper): tags replace categories in the web clipper, with a tag editor in the extension


## [4.0.2] - 2026-09-26

### Changed / 更新内容
- feat: open files in separate windows with copy, edit-and-save and a context menu
- fix(ai): clearer input box in the AI mini window
- fix(widgets): runtime assets 404 on Windows, so preset widgets failed to load


## [4.0.1] - 2026-09-25

### Fixed / 修复
- fix(build): correct Electron file association extensions so Linux AppImage packaging succeeds

## [4.0.0] - 2026-09-25

### Changed / 更新内容
- feat(ui): home page with cards, floating-island layout, liquid glass and a quieter visual style
- feat(widgets): widget runtime, widget store, AI-generated widgets, note embeds and sync
- feat(clipper): Chrome web clipper extension that saves pages into Flota


## [3.10.0] - 2026-09-24

### Changed / 更新内容
- fix(mcp): missing dialog import crashed install-complete/error handlers
- fix(plugin): knowledge graph dimming, auto-fit, and small-graph labels
- fix(whiteboard): keep Mermaid diagrams vector instead of rasterizing
- fix(ui): dark-mode contrast, filter panel, buttons, and bookmarks
- perf: stop several always-mounted components subscribing to the whole store
- fix: strip full markdown syntax from note-list and timeline preview text
- fix: replace native alert/confirm/prompt with in-app dialogs
- feat(timeline): paste or drop images and files into the composer
- feat: open external files read-only, add a native macOS app menu
- feat(ai): dynamic action cards, live note refresh, fix AI silently disabling
- feat(calendar): drag todos onto a date to reschedule, with a live hint
- fix(todo): correct all-day todo handling across timezone conversion and queries


## [3.9.2] - 2026-09-16

### Changed / 更新内容
- feat: improve AI editing and macOS window behavior


## [3.9.1] - 2026-09-12

### Changed / 更新内容
- feat: improve note, AI and whiteboard workflows


## [3.9.0] - 2026-09-07

### Changed / 更新内容
- feat: improve todo drag and whiteboard interactions


## [3.8.1] - 2026-09-07

### Changed / 更新内容
- feat: improve whiteboard and note editing


## [3.8.0] - 2026-09-06

### Added / 新增
- 新增笔记资料包导出，便于携带笔记与关联附件。
- 白板支持插入和编辑 SVG 源码，AI 可结合可编辑元素与 SVG 生成内容。

### Changed / 优化
- 优化 AI 白板文本尺寸、布局和生成提示，精简重复的图表生成逻辑。
- 统一应用图标与列表操作样式，改善笔记、待办及 AI 面板的视觉层级。
- 保留 AI 欢迎页圆球动画、原默认头像与编辑器工具栏的原版操作图标。

### Fixed / 修复
- 修复 AI 辅助输入时的文本选区丢失，调整右键触发交互。
- 改善 AI 待执行操作的确认、重复执行保护及会话切换处理。
- 分离拖拽 Context 与界面依赖，修正热更新时的 Context 一致性问题，并增加回归测试。

## [3.7.4] - 2026-08-27

### Changed / 更新内容
- fix: preserve Windows taskbar pin on upgrade


## [3.7.3] - 2026-08-27

### Changed / 更新内容
- fix: remove missing NSIS include


## [3.7.2] - 2026-08-27

### Changed / 更新内容
- feat: add window pinning and hidden mode


## [3.7.1] - 2026-08-26

### Changed / 更新内容
- 自动生成的版本更新（无新提交详情）


## [3.7.0] - 2026-08-26

### Changed / 更新内容
- feat: improve todo workflows


## [3.6.0] - 2026-08-20

### Changed / 更新内容
- 自动生成的版本更新（无新提交详情）


## [3.5.4] - 2026-08-12

### Changed / 更新内容
- 新增跨端复杂表格版本格式，合并单元格在电脑与手机之间同步时不再丢失结构。
- 旧版 HTML 表格在保存时自动转换为标准 Markdown 表格或 Flota 复杂表格，并保留无法安全转换的原文。
- Markdown 预览支持经过白名单清洗的表格 HTML，电脑端可正确显示手机同步回来的复杂表格。


## [3.5.3] - 2026-08-12

### Changed / 更新内容
- 修复跨设备同步 macOS safeStorage 密文导致的设置解密失败与钥匙串重复提示。
- API Key、密码和访问令牌改为仅保存在本机，并自动清理云端遗留密文。
- 修复富文本编辑区 Tab 键跳出编辑器的问题。


## [3.5.2] - 2026-08-11

### Changed / 更新内容
- ci: refresh apt metadata before Linux build


## [3.5.1] - 2026-08-11

### Changed / 更新内容
- fix: harden note saves and sidebar interactions
- docs: 重构和改进README文档


## [3.5.0] - 2026-06-30

### Added / 新增
- **笔记多格式导出 / 分享**：编辑器新增导出入口，支持 PNG / PDF / Markdown / HTML 四种格式。PDF/PNG 通过离屏窗口渲染自包含 HTML（图片内联 base64、样式内嵌），导出件脱离应用也能正确显示。新增 `src/utils/noteExport.js`、`electron/ipc/exportHandlers.js` 与 `note:export-document` IPC。
- **笔记内位置书签**：笔记导航面板新增「书签」分区，可标记当前阅读/光标位置并一键跳回，按笔记分组持久化；编辑器右键菜单新增「添加书签」（取选中文字或当前块文本为锚点）。新增 `src/store/useBookmarks.js`。
- **正文全文搜索**：笔记导航面板支持搜索正文内容，基于 CSS Highlight API 高亮命中、列出片段，支持 Enter / Shift+Enter 上下跳转（textarea 与 ProseMirror 双模式），并新增快捷键 `Cmd/Ctrl+F` 唤起。
- **侧边栏自定义排序**：主导航按钮支持拖拽排序（带插入指示线），顺序持久化。新增 `src/store/useSidebarOrder.js`。
- **次级侧边栏可拖拽调宽**：拖拽右边缘调整宽度（220–560px），双击复位，宽度持久化。
- **最近笔记批量关闭**：标签右键新增「关闭以上 / 关闭以下 / 关闭其他」，固定项保留。
- **AI 批量编辑笔记**：新增 `edit_notes` 工具，可一次性整理多条笔记的标题与标签，前端以聚合确认卡逐条勾选后应用；聊天快捷指令更新为整理标题 / 整理标签 / 生成日报 / 写小说。

### Changed / 变更
- **AI 自动整理改为建议制**：切换笔记时 AI 生成的标题不再静默覆盖，改为标题下方「AI 建议标题」供用户采纳，并补充「AI 正在整理…」加载条与失败提示。
- **大纲支持 H1–H6**：笔记大纲从仅 H1–H3 扩展到全部六级标题。
- **图片理解（多模态）设置独立成区**：开关由后端 `visionEnabled` 统一裁决，关闭时同步禁用 `read_note_image` 工具并调整系统提示词，前后端口径一致。
- **AI 待确认操作支持并发执行**：执行态由单一 id 改为 Set，多张确认卡可同时应用。
- **画布图片 / 预览图改为仅本地落盘**：上传交由 SyncEngine 增量去重同步，避免每次保存重复直传。
- **HTML 清洗逻辑抽为共享模块**：新增 `src/markdown/sanitizeHtml.js`，预览与导出复用同一白名单。

### Fixed / 修复
- 修复光标停在顶层位置（图片 / 表格等 atom 节点旁，depth=0）时 `[[` 双链补全 `findQueryAtPos` 抛出 RangeError 导致的崩溃。
- 修复「块级图片 + 标题」被序列化为同一行 `![](src)# 标题`、重载后标题格式丢失的问题（块级图片后补 closeBlock）。
- 修复 AI 待确认操作在重启 / 超 TTL 后用确认卡快照重建动作，历史卡片不再误报「已过期」。
- 修复 AI 设置面板 `ai.configSaved` 等翻译 key 缺失导致的 i18n 告警。
- 新增 AI 流式返回的诊断日志（direct / toolLoop 两条路径记录 finishReason 与内容长度），用于定位浮窗偶发空回复。

### Removed / 清理
- 笔记导航面板移除原「最近笔记」列表，功能由书签与正文搜索取代。
- 移除 `noteSummary` 中重复的取图指令，统一收归系统提示词。
- 移除画布保存时的内联直传逻辑，改由同步引擎处理。

## [3.4.0] - 2026-06-24

### Added / 新增
- **AI 会话持久化切换到 SQLite**：新增 [ConversationDAO / ConversationService / conversationHandlers] IPC 链路，AI 会话正文改由主进程数据库持久化，renderer 端 localStorage 只保留轻量索引。
- **AI 主视觉与统一图标体系**：新增 `FlotaAIIcon` 与 `FlotaAIOrb`，AI 入口、面板、浮窗、空状态统一到新的视觉语言。
- **AI 待确认动作卡片**：新增 `pendingActions` 模型与执行器，AI 可在消息内生成批量待办/单动作确认卡片并原地执行。
- **画布 Composer 丰富布局能力**：新增 `src/utils/diagrams/composer/`，扩展 group / graph / screen / badge / callout 等原语，支持更饱满的 AI 画布合成。

### Changed / 变更
- **AI 流式交互重构**：`AIChatView` 切换到统一 `useAIStream` 生命周期，补齐 requestId 过滤、每会话流式草稿缓存、切会话滚动恢复、后台生成状态提示。
- **AI 会话管理精简**：删除未使用的 conversation `getById` 链路，批量删除接通 `deleteMany`，预览摘要字段从持久化索引中移除。
- **AI 面板视觉与浮窗对齐**：思考中状态、工具执行反馈、头像 fallback 与气泡样式统一，AI 静态图标改为单色鲸鱼图形。
- **白板生成 prompt / few-shot 重写**：重构 `aiExcalidrawGenerator` 的 few-shot 与 composer 约束，增强留白、虚线分组、分区层次和多原语混用能力。
- **白板与编辑器玻璃化样式整理**：统一 Excalidraw 面板毛玻璃 token，修正 picker / mobile menu 透明度和层次感。

### Fixed / 修复
- 修复 AI 页面中流式回复期间切换会话/笔记后出现的串台、错误锁定、历史消息错位、滚动定位不准等问题。
- 修复 AI 仍在生成时切换视图导致的输入焦点恢复异常，并显式提示“后台仍在生成”的状态。
- 修复双链引用 hover 预览与 `[[` 补全在右键场景下的残留冲突；右键时预览会立即关闭。
- 修复白板引用预览只能显示“不可预览”的问题，改为复用白板缩略图预览能力。
- 修复白板预览图命名与同步链路不一致的问题，本地白板也会生成可消费的 preview 文件；时间轴失败缓存不再永久卡死。
- 修复 `WhiteboardEditor` 毛玻璃样式调整后残留的 `panelBg is not defined` 运行时报错。
- 修复 AI 配置与流式工具链中的多处稳定性问题，包括内容拦截错误透传、工具循环状态记录和 logger 补充。

### Removed / 清理
- 删除 `src/utils/aiIntentUtils.js`，意图路由逻辑统一收拢到 `src/utils/aiCore/intentRouter.js`。
- 移除 AI 会话持久化中的冗余 preview 字段和旧迁移路径，避免空壳会话继续污染前端状态。

## [3.3.0] - 2026-06-15

### Added / 新增
- **AI 助手「联网搜索」**：新增 `electron/services/websearch/` 服务（默认对接 feedcoop `/search_api/web_search`），AI 设置面板可配置开关 / 服务商 / API Key / 端点 / 返回数，工具循环可在对话中直接检索网络结果。
- **AI 助手「长文档生成」管线**：新增 `electron/services/longtask/`，引入 Planner → SectionAgent → Merge 三段式流式写作（按章节滚动摘要续写、字数估算、可中断），对话中以 `LongDocSteps` 步骤树展示规划/逐章/归并进度，可点开成稿笔记。
- **切换笔记自动 AI 标注**：新增 `useAIAutoAnnotate` hook 与 `ai_auto_title_enabled` / `ai_auto_tags_enabled` 设置，对空标题笔记自动生成标题、对内容自动推荐并合并标签。
- **双链 `[[wiki-link]]` 体系**：新增 tiptap 扩展 `WikiLinkMark` / `WikiLinkSuggestion`，配套 `BacklinksPanel`、`UnlinkedMentionsPanel`、`WikiLinkHoverPreview`、`WikiLinkSuggestionPopup` 组件，新增 `useLinkGraph` 双链索引（自动跳过代码块与行内代码），笔记重命名时全库改写 `[[old]]` → `[[new]]`，保留 `|别名` 与 `#章节`。
- **一级侧栏「最近笔记」轨道**：新增 `RecentNotesRail` 组件 + `useRecentNotes` store（不限数、tab 语义稳定排序、记滚动百分比、不持久化）。
- **知识图谱视图改为「真分离」插件**：内置 `knowledge-graph` 插件通过 manifest `capabilities.views` 声明，运行时经新增的 `app://plugin/<id>/<rel>` 协议按需 ESM 加载、由 esbuild 预编译，禁用插件后主应用 dist 不再包含图谱代码。新增 `usePluginViews` / `usePluginEnabled` store，主侧栏改为数据驱动渲染插件视图（含 `DynamicIcon` 名称解析）。
- 新增 `src/utils/aiCore/`（contextBuilder / intentRouter）、`aiIntentUtils.js`（写作场景意图路由）、`floatingGlassSx.js`（浮窗统一玻璃风样式）。
- AI 配置新增 `ai_limit_max_tokens` 开关与 `ai_vision_enabled` 多模态开关。

### Changed / 变更
- **主进程瘦身重构**：`electron/main.js` 拆出 16 个 IPC handler 模块到 `electron/ipc/`（ai / attachments / dataIO / media / mem0 / note / pluginStore / setting / shortcut / stt / system / systemMisc / tag / whiteboard / window 等），main.js 仅保留启动编排与协议注册；CSP `script-src` 加入 `app:` 来源。
- **AI 服务层重写**：原 `AIChatService.js` 重写为 `electron/services/aichat/` 子模块（tools/dispatcher、stream/streamRequest + sseParser + toolLoop、systemPrompt、memoryContext、noteSummary、PendingActionStore），与新增 longtask、websearch 共同构成 AI 服务层。
- **组件目录大规模重组**：`src/components/` 按职责拆为 `ai/ common/ editor/ filters/ layout/ notes/ plugins/ settings/ sync/ todos/` 子目录，全部 import 路径同步更新。
- 主入口 `src/index.jsx` 注入冻结的 `window.__flotaHost__` 宿主单例（React / MUI / 主题工具 / store / utils），插件视图共享主应用 React 实例，避免双 React / 双 MUI 主题上下文。
- `PluginManager.preinstallExamplePlugins` 支持按 `manifest.version` 自动升级覆盖内置示例插件。
- `App.jsx` 的 `appTheme` 改为 `useMemo` 缓存，并修正初始化 effect 依赖避免重复触发；插件视图统一以 `Suspense + lazyComponent` 渲染。

### Fixed / 修复
- 当用户停留在某插件视图（如图谱）时该插件被禁用/卸载，自动回退到「笔记」视图，避免空白页。
- 修复插件视图选择器在每次 store 通知时返回新数组导致 React `getSnapshot should be cached` 警告与无限重渲染。
- `AIService.saveConfig` 仅在字段存在时写入联网搜索 / Vision / auto-title / auto-tags 等字段，避免被 `undefined` 覆盖。
- 双链索引与全库改名正确跳过 ``` / ~~~ 围栏代码块与行内 `` ` `` 代码，不再误改代码示例中的 `[[xxx]]` 字面量。

### Removed / 清理
- 删除 `electron/services/AIChatService.js`（1105 行单体），逻辑全部并入 `electron/services/aichat/`。
- 删除内置示例插件 `ai-task-planner`（README / icon / index.js / manifest / planner-mui.html）及 `plugins/registry.json` / README 中的对应条目，由 `knowledge-graph` 取代为「视图贡献」类示例。
- 删除 `src/components/notes/GraphView.jsx`（1085 行），其全部逻辑随 `knowledge-graph` 插件包发布。
- 移除 `main.js` 中随 IPC 拆分一同失效的 imports（ipcMain / dialog / clipboard / crypto / https / ImageStorageService / getLocalUsageStats 等）。
- 精简 `window.__flotaHost__`：移除未被任何插件视图使用的 `ReactJSXRuntime / Emotion / Zustand` 三个 import 与暴露字段。
- 简化 `usePluginViews.js` 中 `React.lazy` 加载器：移除冗余的 `Component.default || Component` 二次解包。

## [3.2.1] - 2026-06-03

### Added / 新增
- 新增「笔记导航小窗」（默认快捷键 `CmdOrCtrl+J`）：仿 AI 小窗的浮动玻璃面板，左上角入口在 AI 按钮右侧；展示当前笔记大纲（H1~H6）+ 最近笔记列表，支持搜索、点击大纲条目平滑滚动到对应位置、点击列表项快速切换笔记。Standalone 独立窗口模式同样支持，浮窗位置分别独立持久化（`flota.noteNavigator.position` / `flota.noteNavigator.standalone.position`）。

### Fixed / 修复
- **彻底修复笔记编辑器顶部工具栏在某些窗口宽度下不自动折叠/展开的问题**：之前使用 `scrollWidth` 真实溢出检测，但左侧标题区是 `flex:1 minWidth:0` 会无限压缩到 min-content，导致中等宽度场景永远测不到溢出。改为「实测左侧固定块（标签按钮 / 类型切换器）宽度 + 标题最小可视宽度」做阈值映射，标题不长时也能在窗口稍变窄就立即开始折叠。
- 修复重新打开笔记时上方工具栏不重新计算可见数的问题：新增 `toolbarMeasureSignature` 触发重测；修复因此引入的 `Cannot access ... before initialization` 与 `Rendered more hooks than during the previous render` 错误（抽出 `computeFromClientWidth` `useCallback`、把 `if (!selectedNoteId) return` 早退移到所有 Hook 之后）。
- 修复尝试基于 `useLayoutEffect` 兜底导致的「`Maximum update depth exceeded`」死循环。

### Changed / 变更
- 上下两个工具栏的折叠/展开微动画完全统一：`max-width 160ms ease, margin-right 160ms ease, opacity 140ms ease, transform 160ms ease`，且「更多」按钮的弹出/隐藏与图标项使用同一组过渡。
- 笔记导航小窗与 AI 小窗一致地从应用顶层渲染，非全屏 portal 到 `document.body`、笔记 fullscreen 时 portal 到全屏元素，确保面板永远位于最顶层 stacking context，不再被祖先 `transform/filter` 等限制。
- `compactToolbar` 模式（`max-width: 1180px`）下笔记类型切换按钮只显示图标，节省横向空间。

## [3.2.0] - 2026-06-02

### Added / 新增
- 表格在窗口底部新增常驻浮动横向滚动条，过宽表格不再需要拉到最下面才能左右滚动（`useFloatingTableScrollbar`）。
- 笔记编辑器大工具栏与编辑器内工具栏在窗口宽度不足时自动按优先级折叠到「更多」菜单，避免按钮重叠。
- AI 长笔记上下文管理：短笔记直接全文注入；长笔记仅注入元信息、目录大纲、首尾预览，并新增 `read_current_note` / `search_in_current_note` / `summarize_current_note_section` 三个工具，AI 可按需读取或摘要任意段落。
- 个人中心活跃度热力图改为基于变更日志（`changes` 表）的真实编辑次数统计，新增 `note:get-activity-heatmap` IPC。

### Changed / 变更
- 同步状态弹窗：当 provider 为 webdav 时，待办与其它项时间/失败状态展示统一。
- 抽取 `src/utils/fileUrl.js` 集中处理本地资源路径解析，减少各组件重复实现。
- 精简 `AIChatService` 中三个新工具的样板代码，统一 `_getCurrentNoteLines` 辅助方法。

### Fixed / 修复
- 修复 AI 工具读取长笔记时只能拿到开头内容的问题（前端 `formatNoteContentForAI` 与后端 `truncate` 串联截断）。
- 修复 `AIChatView` / `AICommandCenter` 渲染代码块时控制台 `<pre> cannot appear as a descendant of <p>` 警告。
- 修复 `TimelineView` 同一图片/附件/录音 url 出现多次时 React `key` 重复警告（5 处）。
- 修复历史笔记中残留的内联 `data:image/...` base64 图片在时间轴卡片渲染时触发 `ERR_INVALID_URL` 的问题。

### Removed / 清理
- 删除 12+ 个冗余文件：`OPPOSans R.ttf`、`docs/site/index.html`、`SyncConfigPage`、`SyncProviderSettings`、`syncRegistry`、`ConflictResolver`、`RetryHelper` 以及 4 个废弃 `scripts/`，并清理 `tagUtils` / `shortcutUtils` / `aiContextUtils` 中的死代码。


## [3.1.6] - 2026-06-01

### Added / 新增
- 新增通用附件上传：拖入 / 粘贴 / 复制 PDF、Word、Excel 等任意文件，自动按内容 SHA-1 去重存入 `attachments/` 并支持云同步。
- 新增"附件最大文件大小"设置项（默认 50 MB，可设为 0 不限），超过限制会有明确提示。
- 新增附件块状卡片渲染：编辑器和预览中的附件以蓝色图标 + 文件名的卡片展示，与录音块视觉一致，单击用系统默认应用打开。

### Changed / 变更
- 统一时间轴和笔记编辑器的附件拖入行为，所有入口走相同的存储与渲染管线。
- 改善 WebDAV 同步错误信息：附带具体请求方法和路径，便于定位坚果云流量耗尽等问题。
- CSP 放行 `http:` 图片源，修复内网图片被拦截。

### Fixed / 修复
- 修复拖入文件后显示成 `<a href="attachments/...">…</a>` 字面 HTML 的问题（tiptap-markdown 的 `insertContent` vs `insertContentAt` 行为差异）。
- 修复点击应用内附件链接时被 `system:open-external` 的 URL 校验拒绝的问题；新增 `attachments:open` 专用 IPC，限定仅可打开 `attachments/`、`audio/`、`images/` 白名单目录，并校验文件名防止路径穿越。
- 修复附件保存失败被静默吞掉的问题，现会以弹窗提示具体原因。
- 修复粘贴附件时未识别 `attachments/` 路径导致预览出现链接占位的问题。


## [3.1.5] - 2026-05-22

### Changed / 更新内容
- feat(filters): draggable filter popover with new dimensions and tag waterfall


## [3.1.4] - 2026-05-19

### Changed / 更新内容
- fix(editor): stabilize selection and ai toolbar behavior


## [3.1.3] - 2026-05-19

### Changed / 更新内容
- fix: improve editor window and whiteboard ai flows


## [3.1.2] - 2026-05-18

### Added / 新增
- 新增画布组合图生成管线，支持流程图、时序图、类图、ER 图、思维导图、鱼骨图、甘特图、时间轴、四象限、饼图和架构图的统一编排。
- 新增 Mermaid 图片的 DSL 重画能力，可在画布中选中图像后直接编辑 DSL 并原位替换。

### Changed / 变更
- 重构画布编辑器与 Excalidraw 主题定制，统一顶部工具栏、菜单、属性面板、素材库和滚动条的毛玻璃视觉风格。
- 优化全屏沉浸式写作体验，全屏下隐藏应用顶部栏，同时保留 AI 小窗在全屏容器内可用。
- 优化笔记内 AI 与全局 AI 小窗的联动方式，统一为单实例动态 Portal，避免全屏切换时流式状态中断。

### Fixed / 修复
- 修复全屏按钮文案 key 错误、全屏时 AI 助手浮窗不可见的问题。
- 修复画布 AI 追加后图片资源可能丢失、保存失败仍误报成功的问题。
- 修复组合图 DSL 生成失败被静默吞掉，导致空白或缺块仍提示成功的问题。


## [3.1.1] - 2026-05-13

### Added / 新增
- 新增桌面端本地资源使用量水波展示，并将今日完成率卡片升级为可复用的主题色水波样式。
- 新增 AI 小窗“新建对话”入口，并打通笔记内 AI 与全局对话历史的统一线程管理。

### Changed / 变更
- 重构个人页卡片信息结构，保留瀑布流布局的同时提升浏览顺序，并支持从今日待办/逾期待办直接跳转到待办筛选结果。
- 优化块多选入口与交互，支持工具栏与右键菜单默认显示、重复点击开关、块拖拽排序与更稳定的覆盖层刷新。
- 优化关于页版本与更新体验，应用启动后自动静默检查更新，关于页仅保留轻量状态反馈。

### Fixed / 修复
- 修复桌面端与移动端编辑器在空行、空格和 metadata-only 保存场景下的格式漂移问题。
- 修复 AI 对话历史缺失、笔记内 AI 不生成独立会话、主页面与小窗对话不同步的问题。
- 修复检查更新 403、主进程 handler 丢失、GitHub release fallback 解析失败等更新链路问题。
- 修复个人页“编辑资料”跳转错误、今日完成率空态展示不准等仪表盘问题。

## [3.1.0] - 2026-05-09

### Added / 新增
- 新增全局 AI 命令中心，支持当前笔记问答、知识库搜索、创建待办、总结本周和关联内容发现。
- 新增 AI 上下文包，整合当前笔记、相关笔记、近期待办和 Mem0 记忆，并在回答中展示来源。
- 新增笔记详情浮窗，集中展示笔记元数据与 AI 发现，替代侧边栏推荐入口。
- 新增公共图片预览组件，统一 Markdown、所见即所得编辑器和画布导出的图片查看体验。

### Changed / 变更
- 升级 AI 写入确认链路，待办、笔记和记忆写入前先确认，执行后按类型刷新对应视图。
- 优化同步协议兼容性，桌面端支持 settings 逐 key 时间戳，移动端可解包新格式并保持旧格式写入兼容。
- 优化日历月视图样式，非本月日期整格弱化，选中态恢复轻圆角主色高亮。
- 优化右键菜单、笔记详情浮窗和推荐上下文面板的视觉一致性。

### Fixed / 修复
- 修复图片预览在 100% 附近缩放突变、触控板手势失效和图片导出空 blob 边界问题。
- 修复 AI 待确认操作失败时误报成功、创建待办后待办/日历未刷新的问题。
- 修复笔记列表滚动区域因推荐入口改动失效的问题。
- 修复多端同步中的 manifest 重建保护、settings 类型恢复和画布预览 hash 保留问题。

## [3.0.5] - 2026-03-31

### Changed / 更新内容
- ci: add OSS publish flow and website latest-version download page


## [3.0.4] - 2026-03-30

### Changed / 更新内容
- feat(ai): optimize Mem0Service retrieval and AIChatService prompt rules
- build: auto-generate CHANGELOG.md during npm version lifecycle


## [3.0.3] - 2026-03-30

### Fixed / 修复
- 修复独立窗口模式下笔记保存失败并频繁提示“保存失败，请重试”的问题。
- 修复前端状态管理器对 IPC 返回数据的解构错误，防止笔记数据在同步时被意外清空标签。

### Changed / 变更
- 重构全应用卡片拖拽预览视觉：现在拖拽笔记或待办时，悬浮的卡片将像素级还原列表中的真实样式。
- 新增拖拽边界提示：拖动过程中下方会动态显示常驻的操作引导文本。

## [3.0.2] - 2026-03-27

### Fixed / 修复
- 多选工具栏关闭按钮与顶部栏对齐
- 多选菜单按钮样式统一和优化，增强视觉一致性

### Changed / 变更
- 改进一键版本发布流程，新增 `npm run release:patch:push` 等快捷命令，简化发布操作

## [3.0.0] - 2026-03-13

### Added / 新增
- 新增 FlotaAI：内置 AI 对话与辅助能力，可在应用内直接进行内容生成与整理。
- 新增全新的所见即所得编辑模式，支持更直观的富文本编辑体验。
- 新增手机同步能力，实现桌面端与移动端的数据联动。

### Changed / 变更
- 品牌与应用名称正式切换为 Flota（由原名称升级）。
- 完成一轮 UI 整体调整，改进界面结构、交互流与视觉一致性。
- 将部分原插件能力迁移至应用本体，降低依赖并提升开箱可用性。

### Fixed / 修复
- 修复部分插件模式下能力不可用或配置分散的问题，迁移后稳定性更高。
- 修复编辑与展示割裂带来的体验问题，统一为更连续的编辑-预览流程。

### Docs / 文档
- 更新 3.0.0 发布说明，明确改名、FlotaAI、编辑模式升级与手机同步等核心变化。
- 继续沿用 `npm run release:notes` 从 CHANGELOG 自动提取最新版条目，用于 CI 与 GitHub/Gitee Release 描述同步。

## 2.3.1 (2026-01-13)

### 🔥 重大修复

#### Google Calendar 同步数据完整性修复
- **修复高风险**: description 字段双向同步一致性问题，避免空值覆盖
- **修复中风险**: 四象限属性（重要/紧急）现在完整同步
- **修复中风险**: 标签现在完整同步
- **实现方案**: 元数据编码系统，将扩展字段嵌入 description
  - 格式: `[重要][紧急][标签:tag1,tag2]\n原始描述内容`
  - 向后兼容：旧数据无元数据前缀正常解析
  - 手动编辑：可在 Google Calendar 删除元数据标记

#### 同步字段扩展
- **新增同步**: is_important（重要标记）
- **新增同步**: is_urgent（紧急标记）
- **新增同步**: tags（标签）
- **同步字段数**: 5 → 8 个（+60%）

### 📊 测试覆盖
- 新增编码/解码测试套件（9 个测试用例）
- 测试通过率: 100%
- 包含向后兼容性测试

### 📚 文档更新
- 新增: [Google Calendar 同步数据流分析](docs/GOOGLE_CALENDAR_SYNC_DATA_FLOW.md)
- 新增: [Google Calendar 同步修复说明](docs/GOOGLE_CALENDAR_SYNC_FIX.md)
- 详细的迁移指南和使用示例

### 🔗 相关文件
- `electron/services/GoogleCalendarService.js` - 核心修复（L682-768）
- `electron/services/__test_google_calendar_encoding.js` - 测试套件

---

## 2.3.0 Zeta (2025-12-16)

### 亮点 🎉
- **修复 Windows 通知显示问题**：正确设置 `appUserModelId`，使通知显示正确的应用名称 "Flota" 和应用图标，而不是 "electron.app.Flota"。
- 改进了 AI 服务对第三方/自定义 OpenAI 兼容 API 的支持，修复了空响应导致的 JSON 解析错误以及自定义 API URL 未附带 /chat/completions 导致的 404 问题。
- 优化独立窗口（Standalone）行为：关闭托盘内的“退出”或在应用退出时将强制销毁所有窗口，避免进程残留导致重复启动或主应用无法重新打开的问题。
- Windows 安装程序（NSIS）新增交互式卸载选项，用户可在卸载时选择是否删除本地数据（笔记 / 数据库 / 设置）。
- 修复若干 UI/UX 和前端逻辑问题，包括拖放、HTML 嵌套/水合报错，以及笔记/待办独立窗口的保存/关闭流程。

---

## 主要修复与改进

### Windows 通知系统
- **修复**：在 Windows 平台上设置正确的 `appUserModelId` (`com.flota.app`)，解决通知显示为 "electron.app.Flota" 的问题。
- **改进**：所有通知标题统一使用 "Flota" 或 "Flota - [功能名]" 格式，提升品牌一致性。
- **改进**：为所有通知添加应用图标支持，确保在 Windows 通知中心正确显示应用图标。
- **改进**：优化 NSIS 安装脚本，在安装时正确配置快捷方式属性，确保通知系统能够正确识别应用。

### AI 服务
- 修复：当第三方/自定义 AI 服务返回空或 malformed JSON 时，之前使用 `response.json()` 会抛出 "Unexpected end of JSON input" 的异常。现在统一使用 `response.text()` + JSON.parse 的安全处理方式并捕获错误，防止主进程崩溃。
- 新增：对自定义 OpenAI 兼容 API 的 URL 自动标准化（normalizeApiUrl），当用户填写的 URL 以 `/v1`, `/v2`, `/v3` 等结尾时，会自动追加 `/chat/completions`，避免 404 错误导致请求失败。
- 修复：AI 服务测试接口（testOpenAI、testQwen 等）也采用了更健壮的错误处理与超时保护。

### Windows 安装/卸载与数据保留
- 改进：NSIS 安装脚本（Electron-builder 配置）支持自定义卸载脚本，卸载时弹窗询问用户是否删除数据（包括数据库、配置文件、缓存等）。默认保留（便于重装时恢复），用户选择“删除”则会清理 APPDATA/local 目录中的 Flota 数据。
- 注意：如果你希望默认自动删除，请在 `package.json` 的 NSIS 配置中切换 `deleteAppDataOnUninstall`。

### 独立窗口与进程管理
- 修复：独立窗口（例如笔记独立窗口、Todo 独立窗口）在关闭时可能由于 `close` 事件中 `preventDefault()` 的处理而被阻止退出，配合 `before-quit` 的应用退出流程，导致进程残留。现在，在应用退出时（通过托盘菜单或其他方式触发）会强制销毁所有窗口（`window.destroy()`）以确保程序正确退出。
- 改进：在 `window-all-closed` 事件中，增加对主窗口存在性的检测。如果主窗口仍存在且仅被隐藏（托盘），则不退出；如果主窗口已经被销毁（例如独立窗口单独运行场景），则退出应用。

### 前端/界面修复
- 修复：Quadrant 视图中钩子和 `renderTodoItem` 中未传递 `onDragStart`/`onDragEnd` 导致无法拖动的问题（支持将待办从一个象限拖到另一个象限）。
- 修复：MUI `ListItemText` 的 secondary 中包裹 `div` 导致的 `<div> cannot be a descendant of <p>` 水合错误，统一改为 `secondaryTypographyProps={{ component: 'div' }}` 来避免报错和样式问题。
- 修复：独立窗口关闭前保存逻辑增加超时保护，避免 UI 锁死或窗口无法关闭的问题。

### 其他修复
- 版本号统一：从 “Epsilon” 更新为 “Zeta” 并同步到 `package.json`、主进程以及 README/文档中的版本引用。
- 修复若干插件管理、快捷键、托盘图标显示相关的 bug 和异常处理逻辑，提升稳定性与恢复能力。

---

## 开发者说明 / 升级须知
- 自定义 AI 提供者：现已支持更宽松的自定义地址格式；如果此前遇到 404 或 “Unexpected end of JSON input” 的问题，建议更新到该版本。
- NSIS 卸载脚本：我们引入了 `build/installer.nsh` 的自定义脚本来询问是否删除应用数据；如需更改默认行为，请修改 `package.json` 的 `nsis` 配置（`deleteAppDataOnUninstall` / `include`）。
- 应用退出：为了保证数据一致性和避免残留进程，我们在 `before-quit` 中使用强制销毁窗口来保证退出流程完成。如果你的插件或窗口依赖 `close` 事件上的交互，最好升级并适配新的退出行为，或在窗口中监听 `beforeunload` 并做相应的数据同步。

---

## 已知问题及后续计划
- 部分自定义插件在旧版本中可能依赖 `close` 事件阻塞行为，建议插件作者检查并兼容 `beforeunload` / `__saveBeforeClose` 的调用时机。
- 我们计划在下一版本中：
  - 改善托盘交互体验（图标状态和快捷动作）
  - 提供更详细的卸载清理控制（只删除特定部分数据）
  - 增强插件 API 的退出钩子兼容性

---

感谢你使用 Flota！如需帮助或想查看详细变更，请访问我们的 GitHub 仓库或在应用中提交反馈。
