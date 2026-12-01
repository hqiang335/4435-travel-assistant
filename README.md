# 慢行 · 地图与 AI 旅行助手

慢行把旅行问答和当天的时间表放在同一个工作台。问「宽窄巷子哪里能坐着看川剧，要买票吗」，可以看到有出处的演出建议。再说「带长辈出门，帮我把午餐和下午休息排进去」，助手会给出调整前后的行程，点「接受并更新行程」后就能在地图和今日列表看到变化。

[打开慢行 · 邮箱登录](https://www.modelscope.cn/studios/hqiang335/manxing-travel?mode=full) · [本地课堂演示](#本地启动) · [独立站部署](#部署邮箱独立站) · [工作原理](#工作原理) · [数据保存与分享](#数据保存与分享) · [验证记录](#验证记录)

![成都行程接受 08:30 出发后，左栏显示宽窄巷子和人民公园的时间，右侧地图显示两站与步行路线](docs/verification/langgraph-runtime-2026-12-01/departure-map.png)

## 可以用它做什么

| 旅行中想解决的问题 | 在慢行里怎么做 |
| --- | --- |
| 这个景点怎么玩、要留多久？ | 在地图选中景点，打开旅行助手。它会结合游览日期、同行需要和地点查攻略，给出具体去处、路线或注意事项。点「查看资料来源」可以追到原始网页或平台给出的建议。 |
| 想把一天排轻松些，或者突然要改计划。 | 告诉当天助手哪些要改、哪些预约要保留。可以调整出发时间、游览时长、站序和餐歇，把几个已有景点分到不同天，或取消一站。预览会列出变化，接受后可刷新读回，也可撤回。 |
| 附近吃哪家、两站之间怎么走？ | 按位置、菜系和人均预算找餐馆，比较附近酒店。已核对分店的推荐能定位到地图。可先存为当天备选，再排进时间表。逐段可选步行、骑行、公交地铁或驾车，并打开高德导航。 |
| 出门时要看什么？ | 「今日」和「地图」都能打开涉及区域的逐小时天气。费用页记录实付金额、同行分摊和个人预算。每次改期、拖动或移除行程卡都会更新相关安排。 |
| 怎么接着上次的旅行？ | 从顶部行程名称切换旅行，通过「历史」继续之前讨论的地点或日期。在欢迎页或工作台右上点「登录」，另一台设备使用同一服务地址、同一账号即可继续。 |

**同一次成都验收中的两种结果**

| 和长辈慢慢逛，保存后能看见午餐和休息 | 只问看演出，直接阅读带来源的攻略 |
| --- | --- |
| <img src="docs/verification/langgraph-runtime-2026-12-01/senior-saved.png" alt="熊猫基地安排了 150 分钟，附近午餐点和草堂的半小时休息已进入行程" width="570"> | <img src="docs/verification/langgraph-runtime-2026-12-01/mobile-guide.png" alt="手机视口中，飞猪攻略列出了宽窄巷子内两处可坐着看演出的场所" width="217"> |

## 本地启动

课堂演示建议在演示电脑运行本项目。准备 Node.js 24 和 Git，并使用有本仓库读取权限的 GitHub 账号。首次安装使用下列命令。

```sh
git clone https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
npm ci --prefix services/flyai-bridge
cp .env.example .env.local
```

按下表把需要的服务填入 `.env.local`，然后启动。已安装依赖的演示电脑只需运行下面这一条。

```sh
node scripts/preview-local.mjs --port 4206
```

浏览器打开 [本机慢行](http://127.0.0.1:4206)，演示期间保持终端运行。预览服务启动时读取 `.env.local`。改了配置就重新启动。没有供应商配置时，仍可打开工作台和操作已保存的行程。演示真实地点、问答或天气时，对应接口需要联网。

### 按能力配置

| 要使用的能力 | 在服务端填写 |
| --- | --- |
| 高德地图、地点与路线 | `AMAP_JS_KEY` 和 `AMAP_SECURITY_JS_CODE` 来自同一个 Web 端（JS API）应用。地点和路线查询另外使用 Web 服务类型的 `AMAP_WEB_SERVICE_KEY`。[高德密钥说明](https://lbs.amap.com/api/webservice/guide/create-project/get-key) |
| AI 对话与规划 | 默认使用 `DEEPSEEK_API_KEY` 和 `deepseek-flash`。也可设 `LLM_PROVIDER=qwen` 并配置 `QWEN_API_KEY`。具体模型名和兼容地址见[配置模板](.env.example)及 [DeepSeek 接入说明](https://api-docs.deepseek.com/zh-cn/)。 |
| 确认助手的改程方案 | 在服务端设置长期固定的随机值 `PROPOSAL_SIGNING_KEY`，用它核对预览在接受前是否被改动。未单独配置时，程序使用 `AMAP_WEB_SERVICE_KEY`。[签名与校验实现](lib/trip-planner.mjs) |
| 美团选店与旅行资料 | 填 `MEITUAN_DEVELOPER_TOKEN`。已配置的供应商按当轮问题参与查询。 |
| 飞猪攻略与酒店 | 已有可访问的桥接服务时，填 `FLYAI_BRIDGE_URL` 和 `FLYAI_BRIDGE_TOKEN`。本地预览也可留空 URL，设置 `FLYAI_API_KEY` 和至少 24 字符的独立桥接令牌，启动时会自动连接已安装的飞猪 CLI。线上 Worker 连接独立的 Node 桥接。[桥接部署与核验](services/flyai-bridge/README.md) |
| 和风逐小时天气 | `QWEATHER_API_HOST` 填控制台「设置」里的专属域名，`QWEATHER_API_KEY` 填同一账户的 API Key。也可选用模板里的 JWT 凭据。日期需在供应商预报范围内。[和风 API Host 说明](https://dev.qweather.com/docs/configuration/api-host/) |

只有用于绘制底图的高德 JS Key 会下发浏览器。服务端签名密钥、供应商令牌和本机数据库都留在运行环境。

### 课堂演示可以这样走

课前点「开始一份旅行」，选成都和出发日期。在「地点」搜索成都大熊猫繁育研究基地、杜甫草堂和宽窄巷子，从地点详情点「排入行程」，都放进第 1 天。

1. 打开地图，展示三站的时间和交通。点宽窄巷子问「想坐着看一场川剧，去哪里、怎么收费？」。
2. 切回当天助手，说「同行有老人，想慢慢走。午餐找景点附近的餐馆，下午在景区里留半小时歇脚，帮我更新行程」。在预览里对照三个景点的时长、午餐和休息，再接受。
3. 刷新页面，切换「今日」和「地图」核对时间。展示同步时，先在本地服务登录，再用另一浏览器登录同一服务、打开刚才的行程。如果前两步使用了游客模式，先从账号面板点「带入本机游客数据」。

## 工作原理

```mermaid
flowchart TD
    Input["问题、当前景点或日期、已有行程"] --> Intent["LangGraph 识别这轮要交付什么"]
    Intent -->|咨询、攻略、选店| Research["按问题查飞猪、美团、官网或高德"]
    Research --> Answer["核对地点、日期和来源，返回答案"]
    Intent -->|要求调整行程| Plan["规划器调查时长、餐歇和交通"]
    Plan --> Checks["计算时间，检查固定活动与预约冲突"]
    Checks --> Preview["展示有签名的改程预览"]
    Preview -->|用户接受| Accept["核对版本和签名，应用整组修改"]
    Accept --> Trip["今日与地图读取同一份行程"]
    Trip --> Workspace["个人工作区"]
    Answer -->|保存会话历史| Workspace
    Workspace <-->|慢行邮箱账号| SQLite[("课堂或独立站的 SQLite")]
    SQLite -->|独立站提交后校验| Backup[("私有持久化目录 · 最近两代副本")]
    Workspace <-->|原 Sites 账号| D1[("原站 D1")]
```

**LangChain** 把模型消息和工具参数接到同一套接口。**LangGraph** 规定下一步要执行什么。以长辈同行的请求为例，程序会分别调查每站游玩时长、附近午餐和园内休息，把结果汇合后才排程。即使查餐馆的请求先返回，仍要等其他子任务完成。能否保存由行程版本、签名和排程校验决定。[可放大的架构图](docs/verification/langgraph-runtime-2026-12-01/architecture.svg) · [七张状态图说明](docs/verification/langgraph-runtime-2026-12-01/README.md) · [主图](lib/travel-assistant.mjs) · [慢节奏排程](lib/paced-day.mjs)

网页通过 NDJSON 接收助手逐步传来的进度和结果，支持流式返回的上游模型使用 SSE。这里的账号同步保存用户工作区。执行到一半的模型调用在进程中断后需要重试。[网页流读取](public/demo/assistant-stream.js) · [旅行助手接口](lib/travel-assistant.mjs)

## 数据保存与分享

| 使用方式 | 如何登录 | 数据写到哪里 |
| --- | --- | --- |
| 本地课堂演示 | 点「登录 → 创建账号」，填写邮箱和至少 10 位的密码。以后用邮箱和密码登录。已有的本机用户名可继续填在邮箱栏。 | 演示电脑的 SQLite 文件 `.data/manxing.sqlite`，可用 `MANXING_DB_PATH` 指定其他路径。 |
| 独立邮箱站 | 打开慢行后点「登录 → 创建账号」，填写自己的邮箱和至少 10 位的密码。另一台设备打开同一网址并登录即可同步。 | 单实例运行 SQLite。每次保存成功前，将完整数据库写入私有持久化目录并校验，容器更换时从副本恢复。 |
| 原 Sites v29 | 在原站选「使用 ChatGPT 登录」。[进入原演示站](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site) | 该站原有的 Cloudflare D1。老账号仍可在原站读取。 |

各站分别保存账号和工作区。邮箱在独立版中用作登录名，当前版本没有邮件找回密码。课堂用一台电脑也能展示同步，两个独立的浏览器环境均打开[本地服务](http://127.0.0.1:4206)。用手机演示时，电脑和手机连同一 Wi-Fi，电脑以 `--host 0.0.0.0 --port 4206` 启动，两端打开终端列出的局域网网址。

若要把原站某份行程带到新站，在原站复制分享链接，保留从 `#plan=` 开始的完整片段，把它接到新站首页地址后打开，再点「复制为我的行程」。分享只含行程快照。原站的对话、偏好和私人账目仍在原账号下，同名邮箱不会自动关联两个站的账号。

原来有游客记录的设备，先在**原来的浏览器和网址**登录，再从账号面板点「带入本机游客数据」。游客原件会保留。以前若用的是本机 4176 或 4196，要沿用原协议、主机名和端口（`localhost` 和 `127.0.0.1` 各有一份浏览器存储）。先退出旧预览，用本版在原地址启动一次，登录并带入资料。此后使用同一 SQLite 数据库的本地服务就能读到。

另一台设备直接登录对应账号即可。打开「我的账号」能看到「待同步」或「已同步」。离线编辑会先保存在这台设备，联网后自动补传。两端同时改了同一份行程时，工作台会保留冲突副本供核对。单份行程、对话或偏好档超过 960 KiB 时，账号面板会点名提示，本机保留原件，其他资料继续同步。

| 数据 | 保存位置与可见范围 |
| --- | --- |
| 游客的个人工作区 | 行程保存在当前网站的浏览器存储，对话和偏好保存在 IndexedDB。同一设备上可继续使用。清除该网站的数据会影响游客记录。 |
| 登录后的个人工作区 | 行程、聊天中读到的对话正文，以及主动保存的偏好会自动同步到个人工作区。个人行程里的费用随行程保存。退出后回到游客工作区，设备上的账号缓存按账号分区保留，使用另一账号时打开的是该账号自己的分区。 |
| 这台设备的临时资料 | 同步工作区时会跳过未发送的草稿、阅读位置、供应商的原始接口回包和查询记录。授权后的实时定位用于本次附近搜索和查路，精确起点只保留在当前页面内存。[同步字段](public/demo/workspace-documents.js) |
| 只读分享和下载 | 分享链接包含生成时的行程快照，接收者可独立复制。分享时会移除实付账目和预算字段，私人对话单独保存。已经发出的快照链接无法撤回。下载的 JSON 包含所选行程及账目，不含其他行程、对话和偏好。 |

**课堂备份。** 退出本地预览服务后，把整个 `.data/` 目录复制到自己的备份位置，恢复时在服务停止状态下放回原路径。自定义了 `MANXING_DB_PATH` 时，备份对应数据库及其同名 SQLite 辅助文件。数据库包含个人账号和旅行记录，请勿放进仓库或演示素材包。

### 部署邮箱独立站

给组员分享魔搭全屏网址。组员从页面内的「登录」进入慢行邮箱账号，地图、天气和助手共用发布者配置的服务额度。[慢行全屏分享页](https://www.modelscope.cn/studios/hqiang335/manxing-travel?mode=full)

仓库根目录的 Dockerfile 打包网页、账号服务和旅行助手，监听 `7860`。本次使用魔搭 Docker 创空间的免费 CPU 单实例，配置为**应用公开、源码受保护（Protected）**。自行部署需要已绑定阿里云并完成实名的发布者账号。[魔搭 Docker 创空间](https://modelscope.cn/docs/studios/docker) · [官方部署流程](https://github.com/modelscope/modelscope-skills/blob/main/skills/ms-studio-deploy/references/deployment-workflow.md)

1. 只上传当前版本的运行文件。根目录的 `.dockerignore` 定义构建范围。在 Git 中同步到创空间时，使用下方清单将运行文件导出到单独的目录，再提交到受保护的创空间。账号数据库、开发历史和课堂材料保存在原处。
2. 把应用的直接访问地址设置为 `MANXING_PUBLIC_ORIGIN`（含 `https://`）。在创空间的 **Secrets** 中添加本页配置表中的高德、DeepSeek、美团、飞猪和和风凭据。容器自带飞猪 CLI 与票务日历浏览器；使用内置飞猪桥时设置 `FLYAI_API_KEY`、独立生成的 `FLYAI_BRIDGE_TOKEN`，将 `FLYAI_BRIDGE_URL` 留空。魔搭发布令牌只在发布者本机使用。
3. 挂载可由应用用户写入的持久化目录 `/mnt/workspace`。镜像默认把已校验的最新两代副本保存到 `/mnt/workspace/manxing-account-checkpoints`。备份该目录时按私人账号资料保管。在普通本地磁盘部署可只设置 `MANXING_DB_PATH` 并清空 `MANXING_SNAPSHOT_DIR`。[魔搭的持久化目录说明](https://github.com/modelscope/ms-cookbook/blob/main/AUTH-AND-DISCUSSION.md#创空间部署)
4. 发布后直接打开应用地址，在两个独立浏览器中注册、登录同一账号，保存并读回一份行程。替换容器后再次登录读回，最后从课堂使用的网络检查地图、助手和天气。

```sh
git archive --format=tar HEAD -- Dockerfile .dockerignore package.json package-lock.json \
  public lib drizzle scripts/preview-local.mjs scripts/local-account-auth.mjs scripts/local-account-db.mjs \
  scripts/account-checkpoints.mjs services/flyai-bridge/bridge.mjs services/flyai-bridge/package*.json \
  services/ticket-calendar/reader.mjs services/ticket-calendar/public-offer.mjs services/ticket-calendar/package*.json > /tmp/manxing-studio.tar
```

### 部署到原 Sites 站

`.openai/hosting.json` 保留原 Sites 项目的标识，并声明 D1 绑定 `DB`。Sites 负责登录入口和托管数据库。数据库表在 `db/schema.ts` 定义，结构变更后运行 `npm run db:generate`，将生成的 SQL 与元数据一同保存在 `drizzle/`。[托管配置](.openai/hosting.json) · [数据库结构](db/schema.ts) · [迁移目录](drizzle/)

将需要的供应商变量和签名密钥设在**原站的服务端环境**。构建 `npm run build` 会生成 `dist/server/index.js`。从目标版本向原 Sites 项目发布源码和构建物时，托管平台会应用数据库迁移并保留原网址。GitHub 合并和站点发布是两步。

## 验证记录

在完成上面的依赖安装后，可用以下命令运行自动化测试、类型检查和生产构建。单元测试使用受控输入，复验真实问答、地图或天气需要配置相应服务。

```sh
npm test
npx --no-install tsc --noEmit --incremental false
npm run build
```

| 范围 | 已保存的证据 |
| --- | --- |
| 魔搭公开邮箱站 | 在普通网络接口、浏览器关闭代理的环境下，从公开分享页实测注册、第二会话登录、广州行程读回与账目自动同步。真实请求覆盖高德、和风、飞猪、美团和 DeepSeek。此版本本地回归 632/632。[线上验收与注册截图](docs/verification/modelscope-release-2026-12-01/README.md) |
| 独立邮箱版 | 本地通过 631 项自动化测试。真实 Chrome 的两个独立会话通过 10 项操作检查，包含从嵌入页打开登录、双向同步、离线补传、旧游客数据导入和换号隔离。另用两个相继启动的服务进程验证 HTTPS 代理后的会话与行程恢复。[邮箱注册页面](docs/verification/email-login-2026-12-01/email-registration.png) · [浏览器结果](docs/verification/email-login-2026-12-01/browser-results.json) |
| 独立站容器 | GitHub 的 Linux 环境实测从仓库构建 Docker 镜像。第一个容器通过邮箱注册并保存广州行程，第二个全新容器挂载同一份持久化目录后，使用原邮箱登录并读回该行程。[Linux 构建与容器替换验收](https://github.com/hqiang335/4435-travel-assistant/actions/runs/46612752812/job/142521891391) |
| 账号与同步 | 本地 SQLite 服务使用新账号和独立浏览器测了两轮，每轮 9 项均通过。桌面原有 28.50 元，同账号的手机视口新增 18 元后，桌面自动变为 46.50 元。另核对了 08:30 行程、对话、偏好、离线补传和换账号隔离。[桌面读回截图](docs/verification/account-sync-2026-12-01/desktop-autosync.png) · [完整结果](docs/verification/account-sync-2026-12-01/browser-results.json) · [复跑命令](docs/verification/account-sync-2026-12-01/README.md) |
| 原站发布验收 | Sites v29 在原网址显示「使用 ChatGPT 登录」，会话接口读到线上 D1 已就绪，游客访问个人工作区时收到登录提示。和风实际返回了 12 月 2 日广州番禺的 24 个小时预报。线上同账号两台已登录设备的写入与读回仍待真实会话核验。[原站](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site) · [发布 PR #51](https://github.com/hqiang335/4435-travel-assistant/pull/51) |
| 攻略、选店、行程操作的真实问答 | LangGraph 课堂快照在成都、广州、苏州共 17 题，最后两轮串行各 17/17。较早的并发轮有 2 题超时，供应商补查也曾只核实 1 家店。[逐轮结果和失败记录](docs/verification/langgraph-runtime-2026-12-01/README.md#验收结果) |
| 改程接受、刷新与撤回 | 在真实 Chrome 中接受了长辈改程与 08:30 出发。刷新后查看地图、列表和版本，撤回恢复原安排。报告区分了真实供应商调用、固定回包以及手机视口测试。[浏览器读回](docs/verification/langgraph-runtime-2026-12-01/browser.json) · [同题迁移对照](docs/verification/langgraph-runtime-2026-12-01/README.md#同题比较与耗时) |
| 逐小时天气、导航和实付分摊 | 保存了广州两区的天气交互、成都的高德查询，以及定位、地图配额耗尽、预算与分摊用例。[区域天气](docs/verification/region-weather-2026-12-01/checks.json) · [地图与费用验收](docs/verification/trip-field-tools-2026-12-01/README.md) |
| Worker 与数据库 | 本地运行生产 Worker 并应用 D1 表迁移，实测两个账号各自读写、拒绝过期版本、删除记录和未变更时的轮询。[D1 复验脚本](scripts/verify-account-d1.mjs) |
| 完整回归 | 最终整合版在本地通过 **626/626** 项自动化测试，跳过 0 项，TypeScript 检查通过。加入账号前的 LangGraph 课堂快照为 610/610。[快照对照](docs/verification/langgraph-runtime-2026-12-01/checks.json) · [GitHub Actions](https://github.com/hqiang335/4435-travel-assistant/actions/workflows/ci.yml) |

票价、余票、营业时间和演出排期都依赖指定日期的来源。查不到对应依据时，助手会保留待确认项。具体订票、下单和支付在供应商渠道完成。定位或查路受限时，仍可查看已经保存的安排。

### 开发与版本

| 入口 | 内容 |
| --- | --- |
| [旅行界面](public/demo/) · [后端入口](worker/index.ts) · [共享业务代码](lib/) | 工作台用浏览器 JavaScript 实现，由 React / Vinext 应用托管。Node 本地预览和线上 Worker 复用同一套业务处理函数。 |
| [项目状态与版本索引](docs/PROJECT_STATUS.md) · [OpenSpec](openspec/README.md) · [开发约定](AGENTS.md) | 功能规格、版本边界和如何验收一次改动。 |
| [最终整合分支](https://github.com/hqiang335/4435-travel-assistant/tree/release/2026-12-01-final) · [最终版标签](https://github.com/hqiang335/4435-travel-assistant/tree/manxing-final-2026-12-01) | `manxing-final-2026-12-01` 标识 GitHub 交付版本，v29 是原网址的 Sites 发布版本号。 |
| [原版 4176 标签](https://github.com/hqiang335/4435-travel-assistant/tree/manxing-4176-2026-12-01) · [4196 课堂快照](https://github.com/hqiang335/4435-travel-assistant/tree/snapshot/2026-12-01-langgraph-4196) | 4176 保留迁移前的 Agent，4196 快照保留 LangChain / LangGraph 迁移后的浏览器存储版。端口号是当时的本机演示标识。 |
