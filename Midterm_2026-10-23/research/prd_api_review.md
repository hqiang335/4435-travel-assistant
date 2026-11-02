# API 与求解事实独立复核：必要修改

复核日期：2026-10-21。未修改主文件。范围为 `01_Research_Review.md`、`02_Product_PRD.md` 的 API、求解、许可与费用口径，并核对现有 `research/apis.md`、`api_probe_summary.json`、`deepseek.md`。下列行号是本次读入版本的位置；主文件正在编辑，应用修改时以引用句定位。

读入稿摘要：`01_Research_Review.md` SHA-256 `834fe4633fc5627f5dfb0b17ee3b2618ffe5c61c6a2a02cc57521404b462930a`；`02_Product_PRD.md` SHA-256 `3f5d103d92db5ae5a6fe2bf9ef71cb573c935d6baa00da35491d72da265c655a`。

## 1. [P1] 超时未找到解不能报告为已确定的条件冲突

位置：`02_Product_PRD.md:152`，引用“求解超时可返回已校验可行解；无可行解则返回冲突条件”。相关工具契约第 128 行已经定义 `unknown/timeout`，但本句会让实现者把“本轮未找到”直接当成“真实不可行”。

**影响：** CP-SAT 的 `INFEASIBLE` 指问题已被证明不可行；`UNKNOWN` 可能只是时间/资源限制前未找到解，尚未证明不可行。把后者报告为预约或预算相互冲突，会误导用户放松本可满足的要求，也污染“正确识别无解”的评测。即使状态为 `INFEASIBLE`，具体冲突解释仍须基于约束诊断，不能让模型凭空选择原因。[OR-Tools CP-SAT 官方状态定义](https://developers.google.com/optimization/cp/cp_solver)

**必要修改建议：**

> 求解超时但已有经独立校验的可行候选时，可以返回该候选并标明尚未证明最优。超时未找到可行候选时返回 unknown/timeout，保留原计划，不声称条件必然冲突。只有确定性检查发现冲突，或求解器证明 INFEASIBLE 时，才展示已确认的冲突；不能定位的原因保持未确定。

验收增加一个最小案例：同一已知可行实例设置极短超时，若返回 UNKNOWN，不得计作无解、不得提示必须删预约/加预算。已有 `AC06` 可加入这一分支，无需增加评测总场景数。

## 2. [P2] “所有真实 API 经服务端”需要排除官方浏览器地图 SDK

位置：`02_Product_PRD.md:120`，引用“所有真实 API 调用经服务端适配器”；与第 168 行“浏览器地图 Key 与 Web 服务 Key 分开限制”存在范围歧义。

**影响：** 协调 Agent 的 DeepSeek、POI REST、路线 REST、天气与提交等调用可以由后端适配器掌控，但交互底图 JS/原生 SDK 通常按官方加载方式从客户端连接供应商。若后续实施 Agent 按“所有”给 SDK、瓦片或全部地图资源做统一后端代理/离线打包，会偏离已经选定的官方客户端集成方式。高德 JS 2.0 文档明确只允许在线加载，禁止本地转存或与其他代码混合打包。[高德官方 JS 加载](https://lbs.amap.com/api/javascript-api-v2/guide/abc/load)、[Google 官方 Maps JS 加载](https://developers.google.com/maps/documentation/javascript/load-maps-js-api)

**必要澄清建议：**

> Agent 发起的模型、地点/路线 REST、天气、求解与业务提交调用经服务端适配器；地图底图和官方 JS/原生 SDK 按供应商文档在客户端加载，使用受限制的客户端 Key。服务端凭据不进入客户端。离线模式仅承诺可读的自有行程信息，以及许可允许且仍有效的供应商内容，不承诺离线底图或强制缓存地图 SDK。

第 81 行的离线体验与第 108 行的数据许可原则可以保留，但实施验收应据此区分自有计划持久化和供应商地图资源缓存。

没有提出其他必须修改的 API/费用事实项。复核重点中的 P0/P1 为待实施需求、20 POI/20 OD 为未来覆盖测试、成都 MCP 为有限样本、合成 fixture 的标签、Google 普通 Places 混图限制及 UI Kit 例外，当前已区分。2026-10-21 官方 DeepSeek 快照与 `deepseek.md` 的 Pro-0813/Flash-1017、Pro 无视觉与价表一致；12k 输入、3k 输出按 Pro 高峰未命中缓存计算为 $0.02772，72 次 $1.99584，示例计算无误，且已标非实测。[DeepSeek 官方价表](https://api-docs.deepseek.com/quick_start/pricing/)、[Vision](https://api-docs.deepseek.com/guides/vision/)
