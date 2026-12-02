# 慢行 · 地图与 AI 旅行助手

把旅行讨论、地图和可保存的时间表放在同一个工作台。可以先聊“在成都轻松逛一天，想看公园和老街”，再把选定草案变成可检查的行程预览。**只有接受预览后才会改动正式行程**；保存后可刷新查看，也可撤销。

本文描述当前仓库源码。当前版本包含讨论草案与正式行程的区分、可选个人预算、跨平台安装、专家链接驱动的信息补查和跨行程历史目录。GitHub 与 [Sites 演示站](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site)、[魔搭邮箱站](https://www.modelscope.cn/studios/hqiang335/manxing-travel?mode=full) 分别发布；线上版本以各自发布记录为准。

[本地启动](#本地启动) · [怎么使用](#怎么使用) · [实际架构](#实际架构) · [数据与账号](#数据与账号) · [安装](#安装与离线使用) · [验证](#验证与开发)

![当前工作台：左侧当天安排，中间地图，右侧旅行助手](docs/images/current/workspace-desktop.png)

## 怎么使用

1. **建一份自己的旅行。** 选择城市、起止日期和同行人数。顶部旅行名称用于切换、新建和管理；日期栏旁可改期。
2. **先讨论，再选路线。** 打开旅行助手，按某一天、景点或整段旅行提问。“偏好”里可保存兴趣、节奏、口味与忌口。讨论草案只是建议，正式行程保持原样。
3. **需要保存时明确提出。** 例如“按这版排进今天”或“保留下午的预约，把午餐和休息一起安排好”。助手核对真实地点与接驳，给出完整目标日的调整预览；查看变化后点“接受并更新行程”。
4. **在页面上继续编辑。** “今日”里改停留、锁定预约、拖动顺序、撤销或重做；路段可换步行、骑行、公交地铁或驾车。“地点”搜索与收藏，“费用”记账和设置预算。住宿、餐馆可先留在当天备选。

问“宽窄巷子附近哪里吃川菜”会围绕该景点找；想找自己当前位置附近的地方，再使用“找附近”并授权位置或手动选点。攻略、餐馆、酒店和天气按需查询，来源、未核实项和实际工具结果可在回答中查看。平台生成建议不等于官网公告、实时余票或下单成功。

<img src="docs/images/current/discussion-mobile.png" alt="当前手机界面中的讨论草案，明确标记尚未排入正式行程" width="260"> <img src="docs/images/current/more-mobile.png" alt="精简后的更多菜单，只保留分享、备份、安装和帮助" width="260"> <img src="docs/images/current/help-mobile.png" alt="使用帮助解释讨论、预览和接受保存的步骤" width="260">

“更多”只放分享快照、下载行程备份、安装与帮助。账号在顶部，日期和时间在行程页，预算在费用页；常用编辑不必再绕进菜单。

### 记账与预算

填入的是整笔实付，再选择分摊人。例如两人均摊 100 元，“我的实付”是 50 元。整趟个人上限与每人每餐餐标分别设置：新旅行不预填金额，留空与明确零元不同，来源不明的旧金额会提示确认。

预算进度只统计已记账支出中我的份额，包含记入的交通；未知分摊单独提示。预计费用另列，超支会提醒，但不阻止保存时间合法的行程。助手不会把整趟或多人总额自行拆成餐标。[预算实现与验收](docs/verification/personal-budget-2026-12-02/README.md)

## 本地启动

建议使用 **Node.js 24**，与 GitHub CI、独立容器一致。仓库要求 Node.js ≥22.13；本地账号服务使用内置 SQLite。

```sh
git clone https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
npm ci --prefix services/flyai-bridge
npm ci --prefix services/ticket-calendar
cp .env.example .env.local
```

在 `.env.local` 配置要使用的服务，然后启动：

```sh
node scripts/preview-local.mjs --port 4206
```

打开 [本机工作台](http://127.0.0.1:4206)。启动器会读取 `.env.local`，修改配置后需重启；保留同一网址和端口才能继续读取原浏览器的游客记录。本机默认数据库在 `.data/manxing.sqlite`，测试用 `:memory:` 数据库不会持久保存。

没有外部服务配置时仍可打开工作台、管理已有旅行和记账；真实地图、问答、路线和天气需要相应配置及网络。框架开发模式另用 `npm run dev`，生产构建用 `npm run build`；它们通过 Vinext / Vite 承载同一份界面和共享业务模块。

### 服务端配置

完整字段和注释以 [.env.example](.env.example) 为准，不要把真实凭据写进 README、截图或仓库。

- **地图、地点与路线：** `AMAP_JS_KEY`、`AMAP_SECURITY_JS_CODE` 配置底图；`AMAP_WEB_SERVICE_KEY` 用于服务端地点与路线查询。精确定位按需要授权，坐标转换在 `/api/location/convert` 完成。
- **模型：** 默认 `LLM_PROVIDER=deepseek`，使用 `DEEPSEEK_API_KEY`；源码默认模型为 `deepseek-flash`，默认关闭思考。可通过 `DEEPSEEK_MODEL`、`DEEPSEEK_BASE_URL` 调整，或切到 `qwen` 并配置 `QWEN_*`。这些是当前代码默认值，不代表调用额度或订阅授权。[配置实现](lib/assistant-model.mjs)
- **改程签名：** 设置固定的 `PROPOSAL_SIGNING_KEY`。未单独设置时使用高德 Web 服务密钥兜底；重启时更换密钥会使旧预览失效。
- **餐饮资料：** `MEITUAN_DEVELOPER_TOKEN`。优先查推荐资料再匹配真实分店；明确地图降级时会区分来源。
- **飞猪资料与酒店：** 有桥接服务时配置 `FLYAI_BRIDGE_URL`、`FLYAI_BRIDGE_TOKEN`。本地也可用 `FLYAI_API_KEY` 与至少 24 字符的桥接令牌，启动器自动连接已安装的 CLI；可用 `FLYAI_CLI_PATH` 指定路径。线上 Worker 需独立 Node 桥接。[桥接说明](services/flyai-bridge/README.md)
- **逐小时天气：** `QWEATHER_API_HOST` 和 `QWEATHER_API_KEY`，或模板中的 JWT 凭据。未来日期需落在供应商预报范围内。
- **账号存储：** `MANXING_DB_PATH` 指定本地 SQLite 文件；独立单实例容器可使用 `MANXING_SNAPSHOT_DIR` 的私有持久化副本，二者不同时指定。公开 HTTPS 服务按需设置 `MANXING_PUBLIC_ORIGIN` 与 `MANXING_REQUIRE_HTTPS`。

模型、供应商令牌、签名和数据库均由服务端使用。浏览器按地图配置加载底图，不直接调用带服务端密钥的模型接口。

## 实际架构

### 网页、服务和存储

![当前系统架构](docs/architecture/current/system.svg)

旅行界面主体是 [public/demo](public/demo/) 的浏览器 ES modules。[app/page.tsx](app/page.tsx) 提供 React 壳并加载 `app.js`。本地 [preview-local.mjs](scripts/preview-local.mjs) 使用 Node HTTP 和 SQLite；Worker / Vinext 经 [worker/index.ts](worker/index.ts) 与 [app/api](app/api) 复用 [lib](lib/) 中的处理函数。两种运行环境共用业务代码，账号认证和数据库适配分别处理。

服务返回 NDJSON 的进度、工具结果和最终回答；可流式的模型上游使用 SSE。工作区同步与问答运行分开：保存会话、偏好和 Trip 不是在云端恢复执行中的模型进程，调用中断后需重试。[流读取](public/demo/assistant-stream.js) · [同步](public/demo/workspace-sync.js)

### 现在的主对话怎样运行

![主模型按需调用工具的对话循环](docs/architecture/current/conversation.svg)

当前网页使用 `conversation_protocol=1`：主模型直接读取本轮原话、选中范围、正式行程、偏好、历史、候选与待接受草案，决定回答、追问或调用工具。**当前主要路径不是每轮先做意图分类，再把用户塞进固定模板。** 旧协议和专用规划动作保留兼容路径，不代表每轮都会经过它。

[conversation-tools.mjs](lib/conversation-tools.mjs) 用 LangGraph 管理“执行工具—继续协调—结束／达到用量上限”的循环。攻略、整日草案、选店、真实地点解析、路线、天气和改程是按需工具；资料可以交回主模型综合，也可直接作为该轮交付。开放事实、地点身份、餐标和时间表分别有确定性约束与针对性的审查。原子改动、时间冲突和保留项由程序检查，模型不能用文字覆盖程序失败。

这是 ReAct 风格的工具循环：模型根据工具观察继续行动或回答。ReAct 本身不保证已查到实时信息。混合“票价＋怎么玩”优先一次咨询飞猪，餐饮交给美团；保留适用攻略，再沿专家返回的同地点链接补缺项。飞猪短链接先解析跳转，POI 进入实际内嵌票务页；发现对应商品链接后，读取该商品自身的公开首屏／SKU 数据，把票种、套餐、场次、日期区间和分单位金额对应起来。首屏组件失败或缺少价格时，可用 BASIC 取得 SKU 与日期，再批量读取所需 SKU 的价格。通常只用一至两个旅游平台，已取得所问字段就停止扩展搜索。已知官网公告可按缺项读取。

`get_live_travel_info` 用于直接查询票价、开放等资料，接收对象、城市、日期和主题。`live_status` 区分查询执行和目标完成，记录实际金额、展示／选日类型、缺口及入口。主流程拿到完整专家选稿与补查结果，交付前通读并局部修订，保留标题、列表、表格和引用；浏览器发送后续上下文时保留实际回答全文，不再只传前 2000 字。[链接读取与整合实现](lib/fliggy-ticket-page.mjs) · [完整答案通读](lib/answer-integration.mjs)

**公示价、页面展示价／起价、选日价、余票分别记录。** 攻略金额不升级为官方公布价，多日游、餐饮及其他园区不混入门票报价。飞猪商品数据读取使用短暂匿名会话，不接受用户登录 Cookie；只匹配接口实际返回的日期与票种，遇到登录或验证要求即停止。接口内部数量不当作实际剩余张数，只报告页面是否显示可预订。该路径可以在 Node 和 Worker 运行，不依赖通用浏览器。其他交互日历在 Node 可通过 `PLAYWRIGHT_MODULE_PATH`（可选 `CHROMIUM_PATH`）启用隔离读取，Worker 可配置 `TICKET_CALENDAR` 服务绑定。当前 Sites 未配置这个可选绑定，不承诺覆盖所有平台的选日价格或余票。[商品读取](lib/fliggy-product-page.mjs) · [证据状态](lib/live-travel-evidence.mjs) · [本次稳定性验收](docs/verification/generalization-2026-12-02/README.md)

网页读取不是自动打开 App：Fetch 会取页面正文，不能保证执行每个交互日历、登录态或验证码。读取会记录上游截断、输入长度、整块取舍及失败原因；网页原文上限 12 万字符，给写作模型的是相关完整段落。开发验收会用浏览器和截图对照实际页面，当前 Sites 的运行时没有配置通用浏览器／视觉操作服务。[本次真实网页、混合问答和界面验收](docs/verification/expert-linked-2026-12-02/README.md)

<img src="docs/verification/generalization-2026-12-02/screenshots/chimelong-calendar-0-390.png" alt="普通提问沿飞猪链接读取12月5日分票种价格，并保留攻略" width="260"> <img src="docs/verification/generalization-2026-12-02/screenshots/chimelong-calendar-1-390.png" alt="继续理解刚才的日期和成人票，计算两人合计" width="260"> <img src="docs/verification/generalization-2026-12-02/screenshots/mixed-dining-edit-mobile.png" alt="沿用讨论上下文选择真实餐厅，接受后实际保存行程" width="260">

[travel-assistant.mjs](lib/travel-assistant.mjs) 是业务入口；[jchen-dialogue.mjs](lib/jchen-dialogue.mjs) 保存主对话策略，[agent-skills.mjs](lib/agent-skills.mjs) 保存版本化的运行规则，当前版本 `travel-skills/2.2.0-expert-links`。[agent-runtime.mjs](lib/agent-runtime.mjs) 计量模型、工具、供应商调用和共享时限。开发用的 [OpenSpec Skills](.agents/skills) 与旅行助手的运行规则是两套机制。

### 接受预览，才真正保存

![从建议到预览、实际保存和撤销](docs/architecture/current/acceptance.svg)

讨论草案不会修改 Trip。明确要求改程后，规划工具读取完整目标日、真实地点与接驳，保留固定预约、已完成事项和已确认的手选条件；通过检查后生成带版本、期限、偏好关联和签名的预览。

接受时，浏览器读取最新 Trip 和对话状态，请求 `/api/assistant/accept` 核对签名、版本和约束。**接口返回候选 Trip，浏览器随后才在锁保护下写入 TripStore，并读回确认。** 保存成功后，“今日”和“地图”读取同一份状态；已登录时再由工作区同步上传。重复接受、旧版本和存储失败不会伪造成功。撤销创建新的行程版本并恢复前一份状态，不丢账目。[接受与校验](lib/trip-planner.mjs) · [本机保存与历史](public/demo/trip-store.js) · [浏览器提交](public/demo/app.js)

图的可编辑源文件与代码映射见 [docs/architecture/current](docs/architecture/current/README.md)。

## 数据与账号

<img src="docs/images/current/account-mobile.png" alt="账号页清楚显示同步状态，游客导入按需展开，没有无意义的副本确认按钮" width="260">

- **游客：** 当前网址的行程在浏览器存储，对话和偏好在 IndexedDB。不同协议、主机名、端口、浏览器的资料互不相通；清除网站数据会影响这些记录。
- **登录：** 在本地／独立 Node 版通过邮箱和密码注册或登录；当前没有邮件找回密码。同一服务网址、同一账号可继续行程、已发送对话和保存的偏好。退出后回到游客分区，换账号不会把缓存混在一起。
- **旧游客资料：** 在原来的浏览器和网址登录，展开“我的账号 → 带入游客资料”，检查并带入。原件保留，相同资料不重复创建。设备上没有新资料时会明确提示。
- **同步异常：** 离线修改保留在本机，联网后尝试补传；失败可在账号页重试。两端同时修改时保留云端版本和本机修改副本，行程副本在旅行列表，对话副本在助手历史。关闭提醒只关闭通知，不删除副本。
- **分享与下载：** 只读分享去掉私人对话、个人预算、餐标和账目，接收者可独立复制；已发链接无法撤回。下载 JSON 含这份行程及账目，应自行保管，不等同于完整账号备份。

历史默认列出当前账号所有行程中的消息、草稿和主动新建的对话，按旅行分组。仅打开助手产生的自动空白记录不显示；切换行程采用同一规则。跨行程查看保持当前行程，继续对话则回到原行程。目录使用独立读取序号，旧查询不能覆盖新结果；读取失败可重试，不会冒充空历史。

<img src="docs/verification/live-information-2026-12-02/history-mobile.png" alt="跨行程历史目录，标清所有行程的对话并保留草稿" width="260">

SQLite 账号与 Sites 的 ChatGPT 登录／D1 账号是不同运行入口，同名邮箱不会自动关联各站。更新源码和站点保留既有账号存储，不迁移线上个人数据。

本机数据库默认在 `.data/`。备份前先停服务，再复制数据库及同目录 SQLite 辅助文件；不要提交到仓库。使用独立容器持久化时应保留对应挂载目录，按 [持久化实现](scripts/account-checkpoints.mjs) 管理。未发送草稿、阅读位置、供应商原始回包和查询记录不作为账号同步资料；精确当前位置仅用于当前页面内存中的查询。[同步字段](public/demo/workspace-documents.js)

## 安装与离线使用

从“更多 → 安装或添加快捷方式”查看当前设备的方式。浏览器支持原生提示时直接进入安装；取消后仍可使用网页，失败时可按手动说明继续，不会把点击按钮当作已经安装成功。

- **Android：** Chrome / Edge 的浏览器菜单中选择安装应用或添加到主屏幕；其他浏览器可能只提供快捷方式。
- **iPhone / iPad：** 分享菜单中添加到主屏幕。新系统上其他支持的浏览器也可操作，没有该项时再用 Safari 打开同一网址。
- **Windows / Mac / Linux 的 Chrome / Edge：** 使用地址栏安装图标或浏览器的安装应用菜单。
- **Mac Safari：** 支持的版本可在“文件”中添加到程序坞；没有安装功能时可先收藏网址。

不同浏览器的菜单和安装能力不同，说明页可切换查看其他设备。内嵌页面需先打开独立页面；普通 HTTP 局域网地址可能不能安装完整应用，本机 localhost 属于开发例外。安装入口不会跨网站迁移账号或数据。[MDN 安装指导](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Installing) · [Chrome 官方安装说明](https://support.google.com/chrome/answer/9658361?hl=en&co=GENIE.Platform%3DDesktop)

Service worker 缓存网页外壳。离线时可继续查看和编辑已经保存在当前设备的行程、记账；AI、实时地图、路线、来源读取和天气需要联网。没有缓存过的页面或资料不能保证离线可用。

## 验证与开发

```sh
npm test
npx --no-install tsc --noEmit --incremental false
npm run build
```

当前完整回归 **755 项：753 通过、2 项可选检查跳过**。另以真实模型、飞猪／美团、网页和地图覆盖 **18 城市的 25 个查询场景**，重跑失败题、代表性重复及留出案例；查询有答复不代表已取得全部选日价格。真实浏览器验证还覆盖上下文改程、自主选方案、选店、自然语言接受、实际保存、刷新和撤销。截图为桌面与手机尺寸模拟。[本次稳定性与能力验收](docs/verification/generalization-2026-12-02/README.md) · [前版链接与整合验收](docs/verification/expert-linked-2026-12-02/README.md)。历史目录验收中的延迟及读取错误明确标为故障注入。[实时资料与历史验收](docs/verification/live-information-2026-12-02/README.md) · [工作台验收](docs/verification/workspace-controls-2026-12-02/README.md)

本次合入 jchen 工作台修复：灰蓝地图及旧路线恢复、独立待定餐段与同餐选店补全、小时分钟停留、照片放大、费用缺项展开和预览失效。手动“排入行程”仅保留停留时间和日期。PR #58 的公开商品选日价及跨日协调改动同时保留；最新整合验收见 [发布记录](docs/verification/jchen-main-release-2026-12-02/README.md)。

相关真实问答与保存证据仍保留：

- [讨论草案、预览、已保存状态及杭州留出](docs/verification/browser-stability-2026-12-02/README.md)
- [个人预算、分摊、超支接受、刷新与撤销](docs/verification/personal-budget-2026-12-02/README.md)
- [账号同步、离线补传及分区](docs/verification/account-sync-2026-12-01/README.md)
- [供应商研究与场所攻略](docs/verification/guide-authorship-2026-11-30/README.md)

GitHub CI 在 PR 和 main 推送时运行测试、构建、本地 D1 以及独立容器重建后的账号恢复检查。[CI 配置](.github/workflows/ci.yml) 不包含魔搭或 Sites 部署步骤。合并与发布是两步。Sites 使用对应源码单独打包发布；魔搭从已合入 main 的运行文件更新原创空间，保留原账号检查点目录和现有环境配置。

[开发约定](AGENTS.md) · [OpenSpec](openspec/README.md) · [运行模块](lib/) · [浏览器模块](public/demo/) · [历史版本与验证](docs/PROJECT_STATUS.md)
