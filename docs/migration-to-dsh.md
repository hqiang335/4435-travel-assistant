# 慢行旅行助手 → DeepSeek Harness 迁移设计文档

- 状态：设计稿（Design only，不含实现）
- 范围：`manxing-travel-demo`（慢行）助手运行时
- 对照分支：`integration/jchen-main-2026-12-02` @ `dabbbd0`（评测中的 `main`）
- 目标运行时：DeepSeek Harness（本机实测版本 `0.2.2-rc.5`）
- 依据：`output/main59-jchen-comparison-2026-12-02/` 的 92 份评测、冻结源码、DSH 已安装插件清单
- 配套：目标架构见 [dsh-architecture.md](dsh-architecture.md)，脚手架见 [`dsh/`](../dsh/README.md)

---

## 1. 背景与目标

### 1.1 一句话结论

评测证明**当前瓶颈不在某一次代码改动，而在"手写 LangGraph 编排 + 自由文本语义传递 + 抓网页 + 快模型关推理"这套架构的系统性天花板**。迁移到 DSH 不是换皮，而是把"编排、工具契约、领域准则、上下文管理、恢复循环"这些本该由运行时承担的东西，从 13k 行手写代码里交还给一个已经内置这些能力的运行时。

### 1.2 评测基线（迁移前必须钉死的数字）

| 指标 | main | jchen（合入 #58 前） |
|---|---|---|
| 票价攻略综合 | 51.28 | 52.03 |
| 行程能力综合 | 60.10 | 61.50 |
| 核心票务子问真正答完 | 7/32 | 6/32 |
| 攻略交付 | 25/32 | 26/32 |
| 至少一项独立 SKU 核对的选日价 | 5 题 | 0 题 |
| 平均耗时 / 速度分(0–5) | 81.4s / 1.44 | 87.4s / 1.38 |

### 1.3 要解决的失败类（每条都有题号证据）

| # | 失败类 | 代表题 | 根因层 |
|---|---|---|---|
| F1 | 语义在自由文本子句里丢失，被关键词过滤器误排 | T15 宋城「演出」被截掉 | 编排/工具契约 |
| F2 | 选稿/整合丢步骤，仍标 `complete=true` | T32 省博 5 步→2 行 | 整合 |
| F3 | 冲突拒绝后不恢复，停在报错 | A02/A04/A05/A07/A08 | 编排 |
| F4 | 撞模型用量上限 | T09r2、A02 | 上下文管理 |
| F5 | 把「没读到」写成「未公布」 | T26、T08 | 交付准则 |
| F6 | 内部参数/指令漏到用户正文 | T14/T23/A02/A04/A05 | 交付准则 |
| F7 | 关键票种总缺，只能给起价/让用户自查 | T04/T06/T07/T17/T26… | 数据访问 |
| F8 | 排版重复、长表超宽 | T32/T22/T16 | 交付准则 |

### 1.4 非目标（明确不做，避免迁移膨胀）

- 不重写产品 UI（地图、行程工作台、TripStore、记账、账号）。
- 不换掉"讨论草案 → 预览 → 接受才保存"的产品语义。
- 不追求"全网最低价/库存锁定/下单"（评测也不承诺）。
- 不一次性大爆炸重写；采用绞杀式（strangler fig）逐段替换，每段可回滚。

---

## 2. 现状架构与接缝盘点

现状主链路：`app/api/assistant/route.ts`（Next/Worker）→ `lib/travel-assistant.mjs`（业务入口）→ `lib/conversation-tools.mjs`（LangGraph 循环）→ 若干"工具"与供应商读取模块。

接缝逐项盘点（这是迁移的"切点"）：

| 层 | 现状文件 | 现状问题 | DSH 对应能力 |
|---|---|---|---|
| 模型 | `lib/assistant-model.mjs` | 默认 `deepseek-flash`，`deepseekReasoning` 默认 `off`；provider 仅 deepseek/qwen | `dsh-llm` + `dsh-agent-default-model` + 推理 effort 配置 |
| 工具循环 | `lib/conversation-tools.mjs`（`StateGraph`：`execute_tools → coordinator → {done\|budget}`）、`lib/agent-runtime.mjs` | 手写 3 节点循环 + 硬编码配额（`models 6→24`、`tokens 35000→140000`、`tools 32`、`providers 48`），撞限抛「本次查询已达到模型用量上限」 | `dsh-agent-loop` + `dsh-token-meter` + `dsh-compaction-basic` + `dsh-compaction-tool-result-pruner` + `dsh-spill-policy` |
| 工具契约 | `get_live_travel_info`（自由文本"对象/城市/日期/主题"）、`ticketProductAllowed` 关键词判断 | 自由文本语义丢失（F1） | `dsh-tools` 结构化 schema（枚举/数组参数）+ `dsh-tool-executor-native/ptc` |
| 数据访问 | `lib/fliggy-ticket-page.mjs`、`lib/fliggy-product-page.mjs`、`lib/attraction-web-research.mjs`、`lib/ticket-calendar-reader.mjs` | fetch 抓页 + 可选浏览器日历绑定（`TICKET_CALENDAR`），遇到风控/登录态就断（F7） | MCP（`dsh-mcp-client`/`dsh-mcp-manager`）+ browser-use（`dsh-experimental-browser-use-playwright-mcp` / `chrome-devtools-mcp` / `stagehand-native`） |
| 整合/审阅 | `lib/answer-integration.mjs` | 模型按行号改写全文，丢步骤仍置 `complete:true`（F2、F6、F8） | Skill「交付审阅」+ 子代理结构化校验（schema 校验"步骤是否保留"） |
| 领域准则 | `lib/agent-skills.mjs`（`travel-skills/2.2.0-expert-links`） | 已有一套版本化运行规则，但作为字符串拼进 system prompt，缺"没读到≠未公布"等硬规则 | `dsh-skill` + `dsh-skill-filesystem`（把准则转成可加载 Skill） |
| 确定性校验 | `lib/trip-planner.mjs`、`lib/discussion-plan.mjs`、`lib/visit-access.mjs` | 程序检查能挡住错误写入，但拒绝后主流程不重试（F3） | 保留为校验工具/`tools/post-execute`，配合 `dsh-goal` 循环做"拒绝→拿原因→重试" |
| 嵌入/部署 | `app/api/assistant/route.ts`、`worker/index.ts`、`scripts/preview-local.mjs` | Node 与 Cloudflare Worker 双形态，LangGraph 跑在请求内 | `dsh-sdk-app`+`dsh-sdk-jsonrpc-server`（stdio JSON-RPC）/ `dsh-acp-app` / `dsh-headless` |

> 关键事实：`agent-runtime.mjs` 里的 `limits.models/tokens/tools/providers` 就是 F4 的直接来源。DSH 用 token-meter 驱动的 compaction + tool-result-pruner + spill 自动处理，而不是"撞墙就失败"。

### 2.1 已确认的数据接入现状（2026-12-03 盘点）

团队已经解决了数据接入的"有没有"，缺的是"Agent 是否稳定、语义不丢、可恢复地使用"。现状盘点：

| 供应商 | 现有接入 | 形态 | 迁移到 DSH 的方式 |
|---|---|---|---|
| 高德 | `AMAP_*_KEY`（REST）+ 已在 Codex 配置 `@amap/amap-maps-mcp-server` | 既有 MCP | 用 `dsh-mcp-client` 配置型 bundle 直接接同一个 MCP server |
| 小红书 | 本地二进制 MCP（`xiaohongshu-mcp`，Codex 配置） | 既有 MCP | 同上，按需接入 |
| 美团 | `MEITUAN_DEVELOPER_TOKEN` 直连 HTTP | REST | 封装成 DSH 原生工具，或自建 MCP server |
| 和风天气 | `QWEATHER_*`（JWT/Key） | REST | 同上 |
| 飞猪 | `services/flyai-bridge`（Node 桥接官方 CLI，只读搜索、鉴权、128KiB 上限） | 自建 HTTP 桥 | 封装成 DSH 原生工具（保留桥接进程），或包成 MCP server |
| 飞猪选日日历 | `services/ticket-calendar`（Playwright） | 自建服务 | 用 DSH `browser-use` MCP，或保留为原生工具 |

> 推论：Phase 2 不是"从零建数据访问"，而是"把已有连接器重新暴露到 DSH 的工具/MCP 面上"。评测里 F7 多数不是"没数据"，而是"有数据但 Agent 没走对路"（如 T15 被过滤器误排、T04 没进入日历路径）。

---

## 3. 目标架构

慢行保留自己的产品前端与业务入口，DSH 作为**出进程的 Agent 运行时**接在 `app/api/assistant` 后面。

```mermaid
flowchart LR
    UI[慢行产品 UI<br/>Next.js + 地图 + TripStore] --> API[app/api/assistant<br/>适配层（改写）]
    API -->|stdio JSON-RPC / ACP| DSH[DSH Agent 运行时<br/>慢行预设]

    subgraph DSH[DSH Agent 运行时]
      Loop[agent-loop + 结构化工具 + 领域 Skills]
      Loop --> T1[查票价/查攻略/查路线<br/>typed schema]
      Loop --> SUB[核验子代理<br/>独立实现，非被测读取器]
      Loop --> GOAL[goal 循环<br/>拒绝→拿原因→重试]
    end

    T1 --> MCP[供应商 MCP / 原生工具<br/>飞猪·美团·高德·天气]
    MCP --> BR[browser-use MCP<br/>选日日历等交互页]
    T1 --> CHK[确定性校验<br/>trip-planner / visit-access 复用]
    SUB --> VER[独立核验器<br/>check-public-price-references 思路]

    CHK -->|结构化拒绝原因| GOAL
```

核心设计原则：

1. **语义进 schema，不进字符串**：所有"票种/日期/是否需要演出/联票"都作为类型化参数传递，杜绝 F1。
2. **领域准则做成 Skill**：起价/公示价/选日价/库存/结算价五类分离、"没读到≠未公布"、"选稿必须保留全部步骤"作为可加载、可版本化的指令集。
3. **事实核验独立成子代理**：核验用独立实现（不是被测商品读取器），返回结构化 verdict，不把答案回填。
4. **确定性校验下沉为"可重试的拒绝"**：保留现有程序检查，但把拒绝变成带结构化原因的失败，交给 goal 循环重试，解决 F3。
5. **上下文自动管理**：交给 token-meter/compaction/pruner/spill，解决 F4。

---

## 4. 分阶段迁移路线（绞杀式，每段可回滚）

每阶段"验收标准"直接锚定 1.3 的失败类和评测题，做完即用原装置回归。

### Phase 0 —— 基线 + 回归门禁（不写产品代码）

- **做**：把 92 份评测装置（`cases.json`/`run-travel.mjs`/`run-agency.mjs`/`check-public-price-references.mjs`/`render-responses.mjs`）接进 CI；用 `dsh-llm-replay`（回放 LLM）把"没读到≠未公布""内部参数不漏出""选稿保留步骤"做成确定性断言，不重跑模型也能拦退化。
- **验收**：任意提交都能一键重跑评测并输出 `scores.csv` 与失败题清单；三条确定性断言为绿。
- **回滚**：无（只加测试）。

### Phase 1 —— 模型 + 推理 A/B（不改架构）

- **做**：只动 `assistant-model.mjs` 的参数：`deepseek-flash`→更强模型、`DEEPSEEK_REASONING_EFFORT` 从 `off`→`low/high`，跑 T01–T08 + A01–A06。
- **验收**：量化"模型层"占比——票务完成率、事实错误数、平均耗时三个指标的变化幅度。
- **回滚**：改回两个环境变量即可。
- **决策点**：成本/延迟换正确率的拐点在哪，需要真实配额与延迟数据。

### Phase 2 —— 把已有连接器接到 DSH 工具/MCP 面（不换循环）

- **做**：按 §2.1 盘点，把高德/小红书 MCP 用 `dsh-mcp-client` 配置型 bundle 直接接入；飞猪桥接、美团、和风、`ticket-calendar` 封装成 DSH 原生工具（复用现有 `services/` 与 `lib/*-suppliers.mjs` 代码，不重写）；浏览器日历路径按需切到 `browser-use` MCP。
- **验收**：T03/T05/T09/T13 这类"可读到选日价"的题，在新工具下能稳定拿到票种级数字；F7 从"起价/让用户自查"降为可枚举的残余缺口。
- **回滚**：新工具与旧供应商模块并行，开关切换。

### Phase 3 —— 用 DSH agent-loop + Skills + 子代理替换手写循环（核心）

- **做**：
  1. 建慢行 agent preset（`dsh-agent-preset` + `dsh-persona`）。
  2. 把 `agent-skills.mjs` 的规则翻译成 Skill：`票价核验`、`攻略编排`、`行程改程`、`交付审阅`。
  3. 用 `dsh-tools` 定义结构化工具替代 `get_live_travel_info` 的自由文本。
  4. 混合题用子代理拆分：票务研究 / 攻略 / 独立核验并行，主代理合并。
  5. 委托决策题接 `dsh-goal` 循环：校验拒绝 → 拿结构化原因 → 换解重试。
- **验收（回归必须绿）**：T15（语义不丢）、T32（步骤不丢）、A02/A04/A05/A07/A08（拒绝后能恢复出可接受预览）、T09r2/A02（不再撞 token 上限）、T26/T08（不再写"未公布"）、T14/T23（无内部参数漏出）。
- **回滚**：`conversation-tools.mjs` 保留，DSH 路径与 LangGraph 路径用开关切换。

### Phase 4 —— 嵌入部署（换运行时，不换 UI）

- **做**：`app/api/assistant/route.ts` 改成 DSH SDK/ACP 客户端，把浏览器请求转成 DSH session 请求并流式回传 NDJSON；本地 Node 用 `dsh-sdk-app`（stdio JSON-RPC），Worker 形态用独立 Node 进程桥接（复用现有 `FLYAI_BRIDGE_URL` 的跨进程思路）。
- **验收**：同一 UI、同一"接受才保存"语义，回答耗时与 Phase 1 基线对比；`scripts/preview-local.mjs` 与 Worker 两条路径都能跑通。
- **回滚**：适配层保留新旧双实现，按环境变量切。

### Phase 5 —— 打磨（可选）

- **做**：把排版准则（表格不超宽、去重、引用集中）写进「交付审阅」Skill；评测独立核验器升级为常驻核验子代理；把浏览器日历读取做成可配置、可计量的 MCP 工具。
- **验收**：`format`/`practicality` 维度均值相对基线提升，且有题号证据。

---

## 5. 关键设计决策与风险

### 决策点 D1：模型与推理
- 选项：继续 flash 关推理（便宜快）/ flash 开推理 / 更强模型（贵）。
- 影响：正确率上限、延迟、成本。评测里速度分均值只有 1.44，说明现在"快而不对"；但开推理会拉高延迟，需重定速度档位预期。
- 建议：Phase 1 先测出拐点，再决定预设用哪档；研究/核验子代理单独配强模型+推理，简单轮配便宜模型。

### 决策点 D2：数据接入形态（已大部就绪，剩"怎么包"）
- 事实：高德/小红书已有 MCP；美团/和风是 REST；飞猪是官方 CLI 桥接 + Playwright 日历。缺的是把它们统一暴露给 DSH。
- 选项：既有 MCP 直接接 `dsh-mcp-client`；其余"包成 DSH 原生工具"还是"自建 MCP server"。
- 影响：原生工具开发快、与现有 `lib/` 代码零缝复用；MCP server 可复用（同一 server 同时喂慢行运行时和未来其它 Agent），但要另起进程/部署。
- 建议：高德/小红书走 MCP 直连；飞猪桥/美团/和风先包成原生工具验证正确率，再决定是否沉淀成 MCP server；选日日历用 browser-use MCP 或保留 `ticket-calendar` 服务二选一。

### 决策点 D3：嵌入方式
- 选项：`dsh-sdk-app`（stdio JSON-RPC）/ `dsh-acp-app`（ACP）/ `dsh-headless`（一次性）。
- 影响：`sdk-app` 适合长连、多轮、流式；`headless` 适合一次性无宿主调用。
- 建议：助手对话用 `sdk-app`；评测/批跑用 `headless`。

### 决策点 D4：Worker 部署约束
- 现状：双形态（Node 本地 + Cloudflare Worker），DSH 是 Node 运行时。
- 影响：Worker 不能直接跑 DSH，需要独立 Node 进程桥接（已有 `FLYAI_BRIDGE_URL`、`TICKET_CALENDAR` service binding 先例）。
- 建议：先在 Node 路径验证，再评估 Worker 桥接的运维成本与冷启动。

### 风险与缓解
- **模型路由可用性**：本机 `list_subagent_models` 只返回 DeepSeek Account 一个 provider，子代理能用哪些模型/推理档位取决于账号授权，需在 Phase 1 前确认。
- **迁移期双系统维护成本**：绞杀式换段期间新旧并行，需靠 Phase 0 的回归门禁保证"旧路径不被改坏、新路径必须绿"。
- **把"评分标准"误当成"产品需求"**：评测的 `ticket_complete`/`guide_complete` 是研究性指标，不能简单转成产品硬门槛；迁移验收要用题号证据，不是单看平均分。

---

## 6. 待确认的问题清单

1. **模型/推理预算**：是否允许在 Phase 1 用更强模型或开推理做 A/B？成本/延迟上限是多少？
2. **数据接入形态**：高德/小红书 MCP 是否直接接 DSH；飞猪桥/美团/和风包成"原生工具"还是"自建 MCP server"；选日日历用 browser-use MCP 还是保留 `ticket-calendar`？
3. **部署形态优先级**：先做 Node 本地（`preview-local.mjs`），还是要求 Worker 同步可用？
4. **嵌入方式偏好**：DSH SDK（stdio JSON-RPC）还是 ACP？
5. **文档归属**：本设计文档是放在仓库 `docs/`，还是走团队 OpenSpec/Notion 的规格流程？
6. **交付时间线**：这学期/项目的截止点，决定"先做 Phase 0+1 快速见效"还是"直接冲到 Phase 3"。

---

## 7. 验收度量（把评测指标体系化）

- **正确性**：核心票务完成率（基线 7/32）、独立 SKU 核对的选日价题数（基线 5）、事实错误题数。
- **交付质量**：内部参数漏出题数（基线 T14/T23/A02/A04/A05 共 5 类）、"未公布"误判题数、步骤丢失题数。
- **鲁棒性**：委托决策"拒绝后恢复"成功率（基线 A02/A04/A05/A07/A08 五题全挂）、token 上限触发次数。
- **速度**：平均/中位/P90 耗时，速度分均值（基线 1.44/1.375）。
- **回归**：Phase 0 起，任意阶段提交均能输出上述全部指标的对比表。

> 本设计稿仅做设计与接缝盘点，不修改产品代码、不安装 bundle、不改 profile。实现前先按 §6 拍板，再进入 OpenSpec 的 propose → apply → verify 流程。
