# 慢行 · 4435 旅游助手

面向自由行的地图与 AI 行程工作台。支持自选城市、日期、人数和每日时段：先了解地点、比较安排，再确认保存到行程。

**更新：2026-11-18。** [在线体验](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site) · [平台优先与票价规范 PR #47](https://github.com/hqiang335/4435-travel-assistant/pull/47) · [本次发布与体验步骤](docs/RELEASE-2026-11-18.md)

线上为 **Sites v28**：景点信息先读旅游平台，价格／票种／优惠条件缺项再补官网；普通票价以“票种列表＋注意事项”呈现，不把同行人数当成人数、不自动计算合计。继续保留完整正文／表格、按需读图和地点／日期校验，未新增美团／飞猪接口。[四景点真实回归与发布验收](docs/research/platform-first-ticket-feedback.md)。代码推送至 `codex/official-place-research`，PR #47 待独立检查、尚未合入 main；发布保留原地址和环境配置。本地最终309项测试通过；GitHub Actions仍在启动阶段失败、0 jobs，不能算远端CI通过。

此前 [PR #46](https://github.com/hqiang335/4435-travel-assistant/pull/46) 的整合说明见 [11 月 15 日交付记录](docs/RELEASE-2026-11-15.md)。队友的 [PR #44](https://github.com/hqiang335/4435-travel-assistant/pull/44) 不在本次变更范围内。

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
3. 打开[体验站点](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site)，从“试试成都两日慢游”创建新计划；已有用户可从“更多”进入。检查两个 DAY、`1 / 1.1` 标记和真实路线。
4. 在地点或 DAY 下提问，例如“大概逛多久”“简短一点”“把方所加到第 1 天”。修改类任务检查差异，再接受、刷新、撤回；查询类任务不应改行程。
5. 试一下“历史”、偏好纠正、地图连续点选，以及“每日时间”设置／清除。遇到问题记录网址、设备、问题原文、所选 DAY／地点和截图，便于复现。

## 当前边界与待完成

- **数据仍在本机。** 行程在 localStorage，会话和偏好在 IndexedDB；同一浏览器、同一网址可恢复。本地与线上、不同设备之间不自动同步，账户／D1 云端保存尚未实现。
- **来源并非万能。** 尚无可靠的原始游客评论、分店实时菜单、票务库存／下单；平台 AI 原文不是官方确认。品牌与分店归属、忌口／口味推理和语义重复仍有反例，第二层质量任务 `4.3` 保持未完成。
- **规划范围有限。** 已有行程调整已落地；酒店筛选、真实天气、任意城市完整多日 AI 初始规划及完整营业时间约束仍待后续实现。真实模板不等于通用初始规划已完成。
- **验证分层。** 最终309项Node回归、生产构建和OpenSpec校验通过，真实网页验收与本地接口回归分别留证。早期流式和地图证据仍标其原版本；受控接口测试不代表真实资料质量，浏览器手机视口不等于真机键盘验收。GitHub Actions仍在启动前失败，远端状态以PR检查记录为准。

## 本地运行

建议 Node.js 24 LTS。首次安装：

```sh
git clone https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
cp .env.example .env.local
```

按 [.env.example](.env.example) 填写本机配置；Windows 可直接复制文件。密钥不能写入源码、截图或提交记录。按所需能力配置：

| 能力 | 配置 |
| --- | --- |
| 高德底图、地点、路线 | `AMAP_JS_KEY`、`AMAP_SECURITY_JS_CODE`、`AMAP_WEB_SERVICE_KEY`；三者不可互换 |
| 默认 AI 问答与规划 | `DEEPSEEK_API_KEY`；默认 `deepseek-flash`，可选服务端配置见示例 |
| 美团资料 | `MEITUAN_DEVELOPER_TOKEN` |
| 飞猪资料 | `FLYAI_BRIDGE_URL`、`FLYAI_BRIDGE_TOKEN`；有部署保护时还需服务端 bypass token，详见[桥接说明](services/flyai-bridge/README.md) |

只有高德 Web JS Key 用于浏览器底图；其余敏感凭据留在服务端。缺少模型或供应商配置会限制对应能力，不会自动使用他人的配置。线上环境需独立配置，本机文件不会自动上传。

```sh
node scripts/preview-local.mjs
```

打开终端输出的 <http://127.0.0.1:4173>，保持进程运行。修改后端后需重启；停止预览不会清空浏览器资料。`npm run dev` 是标准开发命令；旧版 macOS 无法启动 Cloudflare 本地运行时时，可用上面的兼容预览，它调用相同业务处理函数。

真机同 Wi-Fi 预览：`node scripts/preview-local.mjs --host 0.0.0.0 --port 4186`，手机打开终端打印的 LAN 地址。手机中的 `127.0.0.1` 指手机自身。

## 验证与资料入口

```sh
npm test
npm run build
```

上述检查不需要真实接口 Key。要执行完整的 282 项检查，先运行 `npm ci --prefix services/flyai-bridge` 安装桥接的固定 CLI 依赖；未安装时其中 2 项完整性检查会明确跳过，其余 280 项仍可执行。

浏览器脚本需另有 Chrome 和 Playwright；可用 `PLAYWRIGHT_MODULE_PATH` 指向安装的 Playwright 入口文件。`tests/response-stream-browser.mjs` 使用受控流；`tests/response-live-ui.mjs --live`、`scripts/verify-response-live.mjs --live` 会访问真实接口并消耗配额，输出请使用新目录，保留原验收记录。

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
