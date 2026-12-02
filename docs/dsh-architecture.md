# 慢行 · 基于 DeepSeek Harness 的 Agents 架构设计

- 状态：设计稿（Design only，含脚手架占位，不含已安装运行时的实现）
- 对照分支：`integration/jchen-main-2026-12-02` @ `dabbbd0`
- 目标运行时：DeepSeek Harness `0.2.2-rc.5`
- 配套：[迁移路线](migration-to-dsh.md) · 脚手架见仓库根目录 [`dsh/`](../dsh/README.md)

---

## 1. 目标（一句话）

把"慢行"现在**手写在 LangGraph 里的编排、语义传递、领域准则、上下文管理和恢复循环**，交还给 DSH 内置的 `agent-loop` + 结构化工具 + Skills + 子代理 + goal 循环；把团队精力从"维护 ReAct 循环和过滤器"转回"设计领域工具、领域准则、领域评测"。

## 2. 架构总览

```mermaid
flowchart LR
    UI[慢行产品 UI<br/>Next.js + 地图 + TripStore] --> API[app/api/assistant<br/>适配层（SDK/ACP 客户端）]
    API -->|stdio JSON-RPC| RT[DSH Agent 运行时<br/>慢行 preset]

    subgraph RT[DSH Agent 运行时]
      ORCH[agent-loop + goal 循环]
      ORCH --> TOOLS[结构化工具<br/>query_ticket_price / query_guide / propose / accept]
      ORCH --> SKILLS[领域 Skills<br/>票价核验·攻略·改程·交付审阅]
      ORCH --> SUB[子代理树]
    end

    SUB --> TICKET[票务研究子代理]
    SUB --> GUIDE[攻略研究子代理]
    SUB --> VERIFY[独立核验子代理]

    TOOLS --> CONN[连接器层]
    CONN --> MCPAMAP[高德 MCP]
    CONN --> MCPXHS[小红书 MCP]
    CONN --> FLYAI[飞猪桥 services/flyai-bridge]
    CONN --> MEITUAN[美团 REST]
    CONN --> QW[和风天气]
    CONN --> CAL[选日日历 ticket-calendar / browser-use]

    TOOLS --> CHK[确定性校验<br/>trip-planner / visit-access 复用]
    CHK -->|结构化拒绝原因| ORCH
    VERIFY --> EVAL[独立核验器<br/>check-public-price-references 思路]
```

## 3. 组件详设

### 3.1 Agent preset（composition）

DSH 的 preset 用 bundle patch 声明（`@deepseek-ai/dsh-agent-preset`）。慢行预设组合 persona + skills + 工具 + MCP + 子代理后端：

```yaml
# dsh/preset/manxing.patch.yml（脚手架见同目录）
- insert:
    - id: preset-manxing
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: manxing
        name: 慢行旅行助手
        description: 地图 + AI 旅行助手：票价核验、攻略、行程改程。
        order: 20
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config: { prefix: '你是"慢行"旅行助手。区分讨论草案与正式行程，只有接受预览才改行程。票价分五类：起价/公示价/选日价/库存/结算价；没查到 ≠ 未公布。' }
          # 下列 row 需自定义插件 + 核对 dsh-tools / dsh-skill 的注册 API（见 §7 TODO）
          - id: tool-manxing        # 结构化工具包（自定义 Host 插件）
          - id: skill-manxing       # 领域 Skills（dsh-skill-filesystem 指向 dsh/skills/）
          - id: mcp-amap            # 高德 MCP（配置型 bundle）
          - id: mcp-xiaohongshu     # 小红书 MCP（配置型 bundle）
```

> 模型路由：研究/核验子代理配"更强模型 + 开推理"，简单轮配便宜模型（`dsh-agent-default-model` + 子代理 `provider/model/reasoning_effort`）。本机 `list_subagent_models` 只返回 DeepSeek Account 一个 provider，可用的模型/推理档位取决于账号授权，Phase 1 前需确认。

### 3.2 领域 Skills（把 `agent-skills.mjs` 翻译成可加载指令集）

现有 `lib/agent-skills.mjs`（`travel-skills/2.2.0-expert-links`）是拼进 system prompt 的字符串。DSH 里改为 4 个可加载、可版本化的 Skill（`@deepseek-ai/dsh-skill` + `dsh-skill-filesystem`）：

| Skill | 职责 | 内置硬规则（治的失败类） |
|---|---|---|
| `ticket-verification` | 查价与报价 | 五类价分离；"没读到 ≠ 未公布"；不把起价/打包价当结算价；票种+日期+含项作为结构化参数（F1/F5/F7） |
| `guide-planning` | 攻略/路线 | 保留专家原文全部步骤；景区专属项目名；取舍要可验证，不给通用模板（F2） |
| `itinerary-editing` | 行程改程 | 预览→接受才保存；锁定预约/已完成记录不可覆盖；拒绝后带原因重试（F3） |
| `delivery-review` | 交付审阅 | 无内部参数/指令漏出；去重；表格不超宽；引用集中；"保留步骤"作为必检项（F2/F6/F8） |

### 3.3 结构化工具（替代 `get_live_travel_info` 的自由文本）

语义进 schema，不进字符串——这是 F1（T15 宋城"演出"被截断）的根治手段：

```jsonc
// query_ticket_price —— 票种/含项用枚举，模型无法"漏字"
{
  "name": "query_ticket_price",
  "parameters": {
    "type": "object",
    "properties": {
      "venue":   { "type": "string" },
      "city":    { "type": "string" },
      "date":    { "type": "string", "description": "YYYY-MM-DD；缺省=当前" },
      "categories": { "type": "array", "items": { "enum": ["成人","学生","儿童","老人","家庭","贵宾","普通席"] } },
      "includes":   { "type": "array", "items": { "enum": ["演出","联票","含船","含交通","夜游","常设展","特展","含演出"] } }
    },
    "required": ["venue", "city"]
  }
}
```

其余工具：`query_guide(venue, city, preference, party_size)`、`query_weather`、`query_route`、`search_place`、`propose_itinerary(day, changes)`、`accept_preview(proposal_id)`、`read_ticket_calendar(venue, date)`。工具实现复用现有 `lib/*.mjs` 与 `services/*` 连接器，不重写（见 §5 映射表）。

### 3.4 MCP 连接 + 原生工具（数据接入层）

已确认的数据接入（见 [migration §2.1](migration-to-dsh.md#21-已确认的数据接入现状2026-12-03-盘点)）：

- **高德** `@amap/amap-maps-mcp-server`、**小红书** `xiaohongshu-mcp`：既有 MCP，用 `dsh-mcp-client` 配置型 bundle 直接接（`transport: stdio`）。
- **飞猪桥 / 美团 / 和风 / ticket-calendar**：REST/桥接/Playwright，先封装成 DSH 原生工具复用 `services/` 代码，再决定是否沉淀成 MCP server。

### 3.5 子代理拓扑（解决 T32 丢步骤、143k token 撞限）

混合题（"票价 + 攻略"）拆成独立上下文子代理，主代理只合并：

| 子代理 | 职责 | 模型建议 |
|---|---|---|
| `ticket-researcher` | 只查票：沿商品日历读票种/日期/含项 | 强模型 + 推理 |
| `guide-researcher` | 只查攻略：保留专家步骤 | 强模型 + 推理 |
| `fact-verifier` | 独立核验（独立实现，非被测读取器），返回结构化 verdict | 强模型 |
| 主代理（orchestrator） | 拆题、合并、套用 delivery-review 准则 | 便宜模型 |

- 上下文膨胀由 `dsh-token-meter` + `dsh-compaction-basic` + `dsh-compaction-tool-result-pruner` + `dsh-spill-policy` 自动处理（替代 `agent-runtime.mjs` 里"撞墙就失败"的 `limits.models/tokens/tools/providers`）。
- 可选用 `dsh-agent-team`（共享任务 DAG）或 `dsh-tool-workflow`（JS 编排脚本）做多景点/多天扇出。

### 3.6 确定性校验 + 恢复循环（解决 A02/A04/A05/A07/A08）

现有 `trip-planner.mjs` / `discussion-plan.mjs` / `visit-access.mjs` 的程序检查**保留**（它们正确挡住了错误写入），但改接到 DSH：

- 校验失败返回**结构化拒绝原因**（不是裸的 `discussion_plan.visits.place_id Invalid`）。
- 交给 `dsh-goal` + `goal-round-driver` 循环：**拒绝 → 拿原因 → 换解 → 再校验**，直到交付可接受预览或明确说明不可行。
- 内部指令用 `ctx.systemPrompt.section()` / `agent.inject()` 走正确通道，杜绝把 `finish.message` 这类内部话术漏进用户正文（F6）。

### 3.7 嵌入（换运行时，不换 UI）

`app/api/assistant/route.ts` 改成 DSH 客户端，把浏览器请求转成 DSH session 请求并流式回传 NDJSON：

- 本地 Node：`@deepseek-ai/dsh-sdk-app` + `dsh-sdk-jsonrpc-server`（stdio JSON-RPC，长连/多轮/流式）。
- Worker 形态：独立 Node 进程桥接（复用 `FLYAI_BRIDGE_URL`、`TICKET_CALENDAR` service binding 的跨进程先例）。
- 评测/批跑：`@deepseek-ai/dsh-headless`（一次性无宿主）。

## 4. 现有代码 → DSH 组件映射

| 现有模块 | 去向 |
|---|---|
| `lib/conversation-tools.mjs`（LangGraph `StateGraph` 3 节点） | 删除，由 `dsh-agent-loop` + `dsh-goal` 接管 |
| `lib/agent-runtime.mjs`（硬配额 + 撞限报错） | 删除，由 token-meter/compaction/pruner/spill 接管 |
| `lib/agent-skills.mjs`（字符串准则） | 翻译成 4 个 Skill（§3.2） |
| `lib/assistant-model.mjs`（模型/推理参数） | 由 preset 的模型路由 + `dsh-llm` 接管 |
| `lib/answer-integration.mjs`（按行改写、丢步骤） | 由 `delivery-review` Skill + `fact-verifier` 子代理接管 |
| `lib/get_live_travel_info` 自由文本工具 | 换成结构化工具（§3.3） |
| `lib/fliggy-*.mjs`、`lib/attraction-web-research.mjs` | 封装成工具/MCP 的读取实现，保留 |
| `lib/trip-planner.mjs`、`discussion-plan.mjs`、`visit-access.mjs` | 保留为校验工具，接 goal 循环（§3.6） |
| `services/flyai-bridge`、`ticket-calendar`、美团/和风 | 保留进程，封装成原生工具或 MCP server（§3.4） |

## 5. 与失败类的对应（可回归验证）

| DSH 组件 | 治 | 回归题 |
|---|---|---|
| 结构化工具 enum/array | F1 | T15 |
| delivery-review Skill + 子代理 | F2/F6/F8 | T32、T14/T23 |
| goal 循环（拒绝→重试） | F3 | A02/A04/A05/A07/A08 |
| compaction/pruner/spill | F4 | T09r2、A02 |
| ticket-verification Skill（没读到≠未公布） | F5 | T26、T08 |
| 连接器层（MCP/工具复用） | F7 | T03/T04/T05/T09/T13 |

## 6. 不变量（迁移前后必须保持一致）

- "讨论草案 → 预览 → 接受才保存"的产品语义不变。
- 供应商数据只读、服务端持有凭据、不写死到浏览器/Worker。
- 事实核验用独立实现，不把核验结果回填成"被测读取器"的答案。
- 用题号证据验收，不只盯平均分。

## 7. TODO（待实现，需对照 live API 核对）

1. 自定义工具插件：核对 `@deepseek-ai/dsh-tools` 的工具注册 API（`ctx.tools` 注册 + schema），再写 `tool-manxing` 宿主插件。
2. Skill 挂载：核对 `@deepseek-ai/dsh-skill-filesystem` 的目录/`SKILL.md` 格式，再落 `dsh/skills/`。
3. MCP `env` 引用：核对 `dsh-mcp-client` README 里 stdio `env` 用 Loader `!!js` 引用 ambient 环境变量的确切语法。
4. 子代理模型路由：确认 DeepSeek Account 授权的模型/推理档位。
5. 本设计是设计稿；实现前按 [migration.md](migration-to-dsh.md) §6 拍板，进入 OpenSpec propose → apply → verify。
