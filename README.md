# 慢行 · 4435 旅游助手

面向中国大陆自由行的地图与 AI 行程工作台。选好城市、日期和同行人数后，可以边看地图边问攻略，比较安排，再把想去的地方排进行程。

## 当前版本 · LangGraph 迁移分支

本分支为 `feature/langgraph-agent-runtime`。旅行助手通过 LangChain 调用模型与工具，由 LangGraph 管理咨询、攻略、选店、排程及复核。原版 4176 的固定标签为 `manxing-4176-2026-12-01`，提交为 `5b6465f`。[架构图与迁移验收](docs/verification/langgraph-runtime-2026-12-01/README.md) · [GitHub 版本页](https://github.com/hqiang335/4435-travel-assistant/releases/tag/manxing-4176-2026-12-01) · [本地运行](#本地运行)

| 在这个版本里可以做什么 | 验证记录 |
| --- | --- |
| 在聊天里说“把今天的出发时间提前到 8:30”，查看新时间表并确认保存。列表和地图显示相同的时间，刷新后保留，也可以撤回。 | [成都两站的前后对照](docs/verification/day-departure-2026-12-01/README.md) |
| 问景区攻略、注意事项和推荐，或委托助手把停留时长、午餐和休息排进行程。 | [问法与改程验收](docs/verification/turn-outcomes-2026-12-01/README.md) |
| 按当天涉及的区域直接看逐小时天气，查看行程时段。 | [广州两区天气验收](docs/verification/region-weather-2026-12-01/checks.json) |
| 从今日或地图删除一站、拖宽助手面板，切换行程后从历史里继续原对话。 | [工作台与跨行程历史验收](docs/verification/workspace-polish-2026-12-01/README.md) |

本版完整自动化测试 592 项通过，生产构建通过。出发时间修改另有真实模型、高德路线及 Chrome 保存读回记录。

## 历史版本 · 2026 年 11 月 29 日整合版

分支 **`integration/release-2026-11-29`** 包含景点检索、多轮问答和行程编辑。11 月 30 日加入每日餐宿备选、本机行程管理和逐段交通安排，并接通飞猪酒店、美团餐馆推荐与地图定位。创建分支时，`main` 的提交为 `1f8bcc3`。[本地运行](#本地运行) · [景点票务检索 #47](https://github.com/hqiang335/4435-travel-assistant/pull/47) · [游客问答 #48](https://github.com/hqiang335/4435-travel-assistant/pull/48) · [行程编辑 #49](https://github.com/hqiang335/4435-travel-assistant/pull/49)

| 想做的事 | 在这个版本里怎么试 |
| --- | --- |
| **连续问同一个景区** | 打开广州长隆，在同一段聊天里依次问「有什么玩的」「票价」「有几个园区」。助手沿用地点，按这一问分别给玩法建议、分园票价和主题园清单。[三轮回复与实际工具调用](docs/verification/dialogue-quality-v1/visitor-guide-nov29/景区攻略/V01.md) |
| **按自己的情况挑玩法** | 试问「带爸爸逛半天，想少走路，只看两处」。协调器把原话、所选地点和最近对话交给检索与写作环节。玩法可取材于场馆导览、实地游记、飞猪或美团，地图用于核对地点和路线。正文挑出看点和取舍，引用可打开网页或供应商原文。[六类景区的实测](docs/verification/dialogue-quality-v1/visitor-guide-nov29/景区攻略/六类景区.md) |
| **看懂票价适用于哪张票** | 问「普通成人白天入园多少钱」时，助手按园区、票种和适用条件核对价目，必要时读取官网图片。平台参考起价、选定日期的售价和可订状态分别取证。[66 份原网页回放](docs/verification/ticket-context-2026-11-28/README.md) |
| **管理本机行程** | 点顶部行程名称，按出发和结束日期区分同城行程。右侧垃圾桶可删除一份，「批量管理」可勾选多份再确认。[手机列表](openspec/changes/manage-saved-trips/evidence/mobile-library.png) |
| **把餐馆和酒店加入当天** | 在「今日」搜索门店，先放入当天备选，再拖到想去的两站之间。酒店也可以放在首站或末站。地图用虚线图标标出备选，排入后变成实线图标并接入路线。[今日页](openspec/changes/day-stays-and-dining/evidence/live-today.png) · [地图](openspec/changes/day-stays-and-dining/evidence/live-map.png) |
| **在地图上看助手推荐的门店** | 打开成都大熊猫繁育研究基地，问「周围有什么好吃的餐馆」或「附近有什么方便早出发的酒店」。正文直接显示美团或飞猪的推荐和门店链接；点「在地图上看」可查看已定位的店。平台与高德的分店名有差异时，卡片会列出双方名称和匹配依据。[同店异名的实际卡片](docs/verification/venue-recommendations-2026-11-30/成都门店卡.png) |
| **安排各站之间怎么走** | 打开当天的助手，问「这几个地方最快的通勤方式，帮我安排下」。助手保留站序，逐段给出建议，点接受后更新日程和导航。想先比较，可以追问「按现在的站序，坐公共交通每段搭哪些线？只告诉我，不用改行程」。[成都及其他三座城市的实测](openspec/changes/plan-multimodal-day-travel/tasks.md#验收记录) |
| **两站之间骑自行车** | 在「今日」点两站之间的交通方式，选「骑行」。下一站按骑行耗时重新排时，电脑可以查看这段路线，手机可打开高德骑行导航。[选择菜单](openspec/changes/plan-multimodal-day-travel/evidence/desktop-menu.png) · [骑行地图](openspec/changes/plan-multimodal-day-travel/evidence/desktop-map.png) |
| **更改已有行程的日期** | 在「今日」日期栏或地图日历选择「修改行程日期」。改出发日会整体平移，保留每天的活动、时刻和支出。缩短时若会裁掉有活动或支出的日期，界面会指出具体哪一天。[改期界面](docs/verification/itinerary-manual-edit/desktop-dates.png) |
| **直接拖动行程块** | 电脑拖卡面，手机长按卡面或拖左侧手柄。相邻卡片会让位，松手完成排序。可以整块移动景区，也可以在同一区域内换序。切到地图或刷新可核对结果，也能撤回。[7 秒拖动录屏](docs/verification/itinerary-manual-edit/reorder-demo.mp4) |
| **连续撤销和重做** | 在「今日」右上角点左箭头退一步，点右箭头恢复一步。Windows 用 `Ctrl+Z` 和 `Ctrl+Y`，Mac 用 `⌘Z` 和 `⌘⇧Z`。每份行程保留最近 50 次修改，刷新或切换行程后可以继续。撤销后保存新的修改会清空旧的重做记录。[桌面截图](docs/verification/itinerary-history/desktop-history.png) · [手机截图](docs/verification/itinerary-history/mobile-history.png) |

### 验证结果与已知问题

- **餐宿推荐。** 本版通过 446 项自动化测试和生产构建。成都、南京共 6 次真实网页问答，按每次回答分别计数，19 个推荐中有 15 个生成了与卡片一致的地图标记，其余 4 个保留平台原文和链接，位置待核实。[逐题结果、工具调用与截图](docs/verification/venue-recommendations-2026-11-30/README.md)
- **行程编辑验证。** 此前加入骑行的版本通过了 435 项自动化测试和生产构建。桌面 Chrome 和手机触屏仿真覆盖 12 组改期与拖动场景、6 组撤销与重做场景，包括连续操作、刷新读回和跨标签页保存。这两组测试使用受控交通数据和助手提案回包。餐宿和逐段交通另有浏览器实测，核对了高德返回的门店和路线。[改期与拖动用例](tests/itinerary-manual-edit-browser.mjs) · [撤销与重做](docs/verification/itinerary-history/checks.json) · [餐宿备选](openspec/changes/day-stays-and-dining/evidence/README.md) · [逐段交通](openspec/changes/plan-multimodal-day-travel/tasks.md#验收记录)
- **对话效果。** 随分支保留的网页实验共 26 题，新旧版各测两轮，包含追问共 108 次提交。新版基础十题两轮均为 10/10。按每题两轮达标次数计，9 题改善、15 题持平、2 题退步。54 次提交中交付正文的次数由 50 增至 54。另测六类景区攻略首问，从 1/6 提升到 6/6。[逐题结果、回复和截图](docs/verification/dialogue-quality-v1/visitor-guide-nov29/README.md)
- **接下来要修。** 一次省力游园建议缺少坡度依据，一次轮椅咨询把第三方提供的柜台位置说得过于确定。实时余票还需要对应日期和时段的证据。新题盲测仍待前述回归稳定后开展。[预约与咨询入口的实点记录](docs/verification/dialogue-quality-v1/visitor-guide-nov29/入口核对/预约与咨询.md)

<details>
<summary>查看 11 月 15 日至 18 日的历史版本、截图与性能对照</summary>

11 月 18 日发布的 Sites v28 加入了平台票务正文、缺项补查官网和按需读图，当时的本地回归为 309 项。[当时的发布与体验步骤](docs/RELEASE-2026-11-18.md) · [四景点发布验收](docs/research/platform-first-ticket-feedback.md)

11 月 15 日的工作台、供应商与响应优化见 [PR #46](https://github.com/hqiang335/4435-travel-assistant/pull/46) 和[交付记录](docs/RELEASE-2026-11-15.md)。

## 相比 11 月 13 日上传版，新增了什么？

对比基线为 [11 月 13 日整合发布版](docs/RELEASE-2026-11-13.md)（GitHub `f02c60e`，Sites v6）。当时已有真实地点、三种交通、手动改程、规则候选、记账分摊和本机保存。下面列的是这之后增加或改善的能力；E02／E03 已通过 PR #45 进入主分支，工作台、供应商和响应优化由本次 PR #46 整合。

| 模块 | 11 月 13 日版本 | 现在可以做什么 |
| --- | --- | --- |
| **AI 对话与改程** | 主要是手动操作和“多停留”规则候选 | 自由提问、连续追问，查景点／餐厅、沿途推荐、导航；对已有某天行程提出增点、替换、调整顺序或时长的建议。先看前后差异，点“接受并更新行程”才保存，可刷新读回、撤回；固定／已完成等活动受保护。 |
| **资料与来源** | 高德地点与路线信息 | 高德负责地点身份、地图和交通；景点票价／预约／活动先通过既有Search／Fetch读取旅游平台公开正文，缺项再查官网栏目并按需读图。校验地点／票种／日期，排除套餐与评论价格，普通票价列点展示。来源可查看；未核实的信息与实时库存保持未知。 |
| **会话与偏好** | 没有完整的自由对话历史 | 按旅行、DAY 或地点讨论；保留历史、草稿和阅读位置，支持切换／新建会话。明确偏好可以纠正、忘记，后续规划读取有效条件。 |
| **桌面与手机工作台** | 手机布局优先，桌面适配后置 | 桌面显示侧栏、行程与地图；手机保留底部导航和可展开行程。助手可拖动贴边，地点与聊天面板适配视口；修复 WebKit 弹窗、键盘模拟和来源展开后的布局移位。 |
| **真实模板与景区层级** | 成都旧样例混有模拟活动 | “成都两日慢游”创建时核对 7 个真实高德地点及路线；景区与园内活动显示为 `1 / 1.1`，地图和列表对应。已有计划继续保留，不虚构酒店、预约或账单。 |
| **地图点选** | 详情等待、反复查询和选点跳动影响操作 | 点地图保留中心与缩放，立即显示名称／加载卡；同请求合并、短时详情缓存、前台请求优先，过期响应不会覆盖新选点或重开已关闭卡片。 |
| **每日时间** | 默认每日结束时间会限制加点 | 新计划默认不设结束时间；可逐日指定、修改或清除。仍检查开始时间、预约和当天日界线；旧计划已有时间保留，可手动清除。 |
| **响应速度与阅读** | 尚无自由对话模型链路 | 简单问候／已知字段走快速路径；同条件原始资料可短时复用，“简短一点”不再重新检索。可安全展示的正文分块出现，重要规则先审校；支持标题、列表、表格、可点击引用，取消或中断后保留已显示内容。 |

11 月 13 日已有的地点记账、同行分摊、个人预算、照片、手动交通切换、分享快照与导出继续保留，**不重复算作本轮新增**。

## 效果截图

以下均为真实产品截图。地图和每日时间图是在当前 v25 线上重新操作拍摄；问答来自 v25 的真实模型／供应商验收。改程预览保留 E03 真实验收截图，用于展示已加入的确认保存流程。手机图为浏览器 390px 视口。[截图来源与边界](docs/images/release-2026-11-15/README.md)

**桌面工作台：行程、景区内安排与真实地图同时可见。**

![桌面工作台，左侧行程与右侧高德路线地图](docs/images/release-2026-11-15/desktop-workspace.png)

| 手机地图与园内安排 | 地点追问与精简正文 |
| --- | --- |
| <img src="docs/images/release-2026-11-15/mobile-map.png" alt="手机地图，人民公园与鹤鸣茶社层级标记" width="310"> | <img src="docs/images/release-2026-11-15/assistant-duration.png" alt="成都欢乐谷游玩时长的实际回答，来源按需展开" width="310"> |

| AI 改程先预览、再确认保存 | 每日结束时间可以留空 |
| --- | --- |
| <img src="docs/images/release-2026-11-15/agent-proposal.png" alt="新增方所前后对照与接受并更新行程按钮" width="310"> | <img src="docs/images/release-2026-11-15/daily-time.png" alt="每日时间设置，结束时间可选并可清除" width="310"> |

## 响应优化的实测效果

这里比较的是**优化前 v19 与优化后 v23 后端**，不是与尚无该 AI 链路的 11 月 13 日版比较。v25 与 v23 后端一致，另修复了消息区域滚动。相同站点、DeepSeek Flash、日期和人数，每条路径尝试 3 次；下表为成功回答的完整耗时中位数。

| 场景 | 优化前 | 优化后 | 变化 |
| --- | ---: | ---: | --- |
| 问候 | 2.98 s | 0.55 s | 无需模型调用 |
| 重复问同一门票问题 | 22.25 s | 4.89 s | 复用适用的原始资料，避免重复查源 |
| 要求“简短一点” | 10.13 s | 1.94 s | 1 次模型调用，0 次新检索 |
| 问游玩时长 | 33.16 s | 15.15 s | 减少协调、检索和无关材料 |
| 景区介绍 | 34.86 s | 14.54 s | 首段正文中位 **10.87 s** 开始显示 |

全组 21 次请求：旧版 16 次得到答案、5 次失败；新版 20 次得到答案、1 次传输中断，失败均保留。不同版本顺序测试、样本很小，不能把这些数字当作稳定 SLA。票价、预约等内容可能等待审校完成再出现。[完整报告、p95、调用和 Token 记录](docs/research/2026-11-15-response-performance-verification.md)

## 队友快速跟进

1. 阅读本页和[本次交付记录](docs/RELEASE-2026-11-15.md)，再看 [E03 实现说明](docs/architecture/E03-IMPLEMENTED.md)及对应 OpenSpec；历史报告保留其当时版本，不代表最新状态。
2. 工作区有未提交内容时先保留自己的改动，再更新 `main` 并建立任务分支；PR #44 继续单独处理。
3. 在当前分支启动本机工作台，点「开始一份旅行」选择城市和日期。可从顶部行程名称切换或管理已保存的行程。
4. 在地点或 DAY 下提问，例如“大概逛多久”“简短一点”“把方所加到第 1 天”。修改类任务检查差异，再接受、刷新、撤回；查询类任务不应改行程。
5. 试一下“历史”、偏好纠正、地图连续点选，以及“每日时间”设置／清除。遇到问题记录网址、设备、问题原文、所选 DAY／地点和截图，便于复现。

## 11 月 18 日记录的边界与待完成项

- **数据仍在本机。** 行程在 localStorage，会话和偏好在 IndexedDB；同一浏览器、同一网址可恢复。本地与线上、不同设备之间不自动同步，账户／D1 云端保存尚未实现。
- **来源并非万能。** 尚无可靠的原始游客评论、分店实时菜单、票务库存／下单；平台 AI 原文不是官方确认。品牌与分店归属、忌口／口味推理和语义重复仍有反例，第二层质量任务 `4.3` 保持未完成。
- **规划范围有限。** 已有行程调整已落地；酒店筛选、真实天气、任意城市完整多日 AI 初始规划及完整营业时间约束仍待后续实现。真实模板不等于通用初始规划已完成。
- **验证分层。** 最终309项Node回归、生产构建和OpenSpec校验通过，真实网页验收与本地接口回归分别留证。早期流式和地图证据仍标其原版本；受控接口测试不代表真实资料质量，浏览器手机视口不等于真机键盘验收。GitHub Actions仍在启动前失败，远端状态以PR检查记录为准。

</details>

## 本地运行

建议使用 Node.js 24 LTS。首次获取 12 月 1 日的收尾前版本，可直接克隆对应分支。

```sh
git clone --branch feature/langgraph-agent-runtime https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
cp .env.example .env.local
```

已有干净工作区可先执行 `git fetch origin --tags`，再执行 `git switch feature/langgraph-agent-runtime`。要对照已发布的 4176，可用 `git switch --detach manxing-4176-2026-12-01`。服务凭据填写在本机的 `.env.local`。[配置示例](.env.example)

| 能力 | 配置 |
| --- | --- |
| 高德底图、地点、路线 | `AMAP_JS_KEY`、`AMAP_SECURITY_JS_CODE`、`AMAP_WEB_SERVICE_KEY`；三者不可互换 |
| 默认 AI 问答与规划 | `DEEPSEEK_API_KEY`；默认 `deepseek-flash`，可选服务端配置见示例 |
| 美团资料 | `MEITUAN_DEVELOPER_TOKEN` |
| 和风逐小时天气 | `QWEATHER_API_HOST`、`QWEATHER_API_KEY`，也支持配置示例中的 JWT 凭据 |
| 飞猪资料 | `FLYAI_BRIDGE_URL`、`FLYAI_BRIDGE_TOKEN`；有部署保护时还需服务端 bypass token，详见[桥接说明](services/flyai-bridge/README.md) |

只有高德 Web JS Key 用于浏览器底图；其余敏感凭据留在服务端。缺少模型或供应商配置会限制对应能力，不会自动使用他人的配置。线上环境需独立配置，本机文件不会自动上传。

```sh
node scripts/preview-local.mjs --port 4196
```

打开终端输出的 <http://127.0.0.1:4196>，保持进程运行。修改后端后重新启动。行程保存在当前浏览器中。`npm run dev` 是标准开发命令，上面的兼容预览调用相同的业务处理函数。

真机同 Wi-Fi 预览：`node scripts/preview-local.mjs --host 0.0.0.0 --port 4186`，手机打开终端打印的 LAN 地址。手机中的 `127.0.0.1` 指手机自身。

## 验证与资料入口

```sh
npm ci --prefix services/flyai-bridge
npm test
npm run build
```

第一条命令安装飞猪桥接的固定 CLI，供其中两项完整性测试使用。自动化测试与构建可以在没有真实接口密钥的环境中运行。

浏览器脚本需另有 Chrome 和 Playwright；可用 `PLAYWRIGHT_MODULE_PATH` 指向安装的 Playwright 入口文件。`tests/response-stream-browser.mjs` 使用受控流；`tests/response-live-ui.mjs --live`、`scripts/verify-response-live.mjs --live` 会访问真实接口并消耗配额，输出请使用新目录，保留原验收记录。

要复验改期与拖动，先按上文启动预览，然后在另一终端运行 `DEMO_URL=http://127.0.0.1:4196 node tests/itinerary-manual-edit-browser.mjs`。如果 Chrome 安装在自定义位置，可通过 `CHROME_PATH` 指定可执行文件。

| 资料 | 用途 |
| --- | --- |
| [项目现状](docs/PROJECT_STATUS.md) / [11 月 15 日交付](docs/RELEASE-2026-11-15.md) | 当前范围、版本、团队接续与验收 |
| [E03 实现](docs/architecture/E03-IMPLEMENTED.md) / [运行时 Skills](docs/architecture/RUNTIME-SKILLS.md) | Coordinator、Researcher、Planner、Reviewer，提案与保存保护 |
| [供应商接入](docs/verification/supplier-integration/RESULTS.md) / [第二层质量](docs/verification/layer-two/RESULTS.md) | 美团、飞猪、来源归属、实际增益和失败 |
| [响应优化](docs/research/2026-11-15-response-performance-verification.md) / [地图与时间修复](docs/verification/ui-fixes-2026-11-15/README.md) | 最新实现、性能与交互证据 |
| [OpenSpec](openspec/README.md) / [项目开发约定](AGENTS.md) | 需求、变更、验证与进度同步 |
| [Notion 执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13) / [E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b) | 团队计划与更新记录 |
| [协作流程](docs/planning/COLLABORATION.md) / [历史日程](docs/planning/SCHEDULE.md) | 分工、PR 与历史计划；日程本身不表示功能已完成 |

11 月 5 日设计 Demo 在 `public/design-demos/`，运行 `node scripts/preview-design-demos.mjs` 可查看；它是历史设计归档，使用示例数据。正式工作台与归档 Demo 分开维护。
