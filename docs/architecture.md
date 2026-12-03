# 慢行助手架构文档

> 维护说明：新增信息需求（子题）时，先在本文件的供应商能力路由表里确认"该问谁"，再动手改代码。让专家做专家该做的事。

## 一、供应商能力边界（谁擅长什么）

| 信息需求 | 首选来源 | 次选/补充 | **绝不问** |
|---|---|---|---|
| 票价/票种/含项/购票入口/演出场次 | 飞猪票务 | 官方公示价（网页） | 高德 |
| **预约规则/开放公告/参观须知** | 官方页 + 网页检索 | 高德 opening_week（仅作参考） | **飞猪**（平台票务链接没有这些内容） |
| 营业时间/电话/地址/评分/人均 | 高德详情直读（快路，零模型） | 网页 | 飞猪 |
| 攻略/看点/游览路线 | 飞猪攻略（guide→flyai 直出） | 网页攻略 | — |
| 餐饮推荐/选店 | 高德发现（主源） | 美团（仅 `MEITUAN_ENABLED=1` 时机会式补充） | 飞猪（不选餐厅） |
| 评论/口碑 | 高德评分 | 网页/美团（开时） | 飞猪 |
| 交通/接驳核算 | 高德路线 | — | 平台文本 |

## 二、开关

- **美团开关**：`MEITUAN_ENABLED=1` 显式启用，默认关闭（供应商繁忙期）。开启处：`.env.local`。关闭时餐饮直接高德主源、不调用美团、不提"美团繁忙"。
- **DSH 混合闸**：`MANXING_DSH=hybrid` 把改程意图路由到 DSH 改程子代理（preview_change），票务/攻略/规划仍走 LangGraph。`MANXING_DSH=1` 全部走 DSH。

## 三、流程架构（当前）

```mermaid
flowchart TB
  U[用户问题] --> GATE{hybrid 闸<br/>interpretTravelTurn}
  GATE -- 改程 --> DSH[DSH 改程子代理 preview_change]
  GATE -- 其他 --> G[LangGraph 主流程]
  G --> I[意图 turn_outcome → 计划 coordinator]
  I --> LOOP[主模型工具循环 jchen<br/>同消息内多个只读工具并行预取]
  LOOP --> T1[consult_travel 研究 → 研究子图<br/>供应商路由表分配来源 → 证据管线 → writer]
  LOOP --> T2[get_live_travel_info / find_place / preview_changes / finish]
  T1 --> GZ{审核闸: 预算/地理/交付}
  GZ -- 拒绝带正确做法 --> LOOP
  GZ -- 通过 --> INT[answer_integration + 确定性装配<br/>prose时间校验/时间表重渲染/入口过滤]
  INT --> OUT[result → NDJSON 流]
```

## 四、已落地的分工机制（commit 对应）

- 快路路由表：`lib/fast-path-routing.mjs`（单店联系方式/营业时间 + 多地点营业时间，零模型直答）。
- 并行预取：`lib/conversation-tools.mjs` 同消息多个只读工具 `Promise.all`（共享补充预算）。
- 供应商路由：`lib/supplier-routing.mjs` + `lib/attraction-web-research.mjs`（预约/开放类不沿平台票务链接，官方一次检索优先）。
- 审核闸：预算闸（conversation-tools）、地理关系闸（discussion_delivery_review）、prose 时间机械校验（answer-integration）。
