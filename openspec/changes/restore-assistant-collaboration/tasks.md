## 1. 证据和共同问题
- [x] 1.1 固定 #50 和当前基线，记录截图及源码因果、共同多轮问题与判据，区分既有声称和重跑证据。
- [x] 1.2 为单日误路由、假设委托、并列简称选店、新增锚点与连续修订建立失败／成功回归。

## 2. 主模型协作和联合修改
- [x] 2.1 补齐偏好追问与委托判断规则、可修复的工具前置条件、只读硬边界与有界重试。
- [x] 2.2 修复已知地点／活动引用和两餐选择解析，保持固定项、范围、版本及账目校验。

## 3. 用户可见操作
- [x] 3.1 独立展示并编辑午晚餐空档，覆盖今日、地图侧栏、预览与刷新。
- [x] 3.2 恢复分类偏好入口并复用现有作用域、保存和遗忘逻辑。

## 4. 对比验收与交付
- [x] 4.1 执行相同真实模型问题，对比 #50、当前基线和候选；记录失败及限制。
- [x] 4.2 完成事务生命周期、固定项／费用不变、全量单元检查、类型检查、构建和浏览器验收。
- [x] 4.3 产出可复查差异报告和候选预览，更新 Notion 和任务证据，不修改生产部署。

## Evidence

- 基线：PR #50 `d53ee22a450426f22f6ae251c51002980f4a484f`，当前 `ba6c083e6f0b15412783e9872feb243dca02bd0c`；使用独立副本，原工作区未改。
- 新回归最初 8 条中 6 条失败，修复后全部通过；后续加入卡片、明确站数和固定钟点的回归。`tests/assistant-recovery.test.mjs`、`tests/reserved-meals.test.mjs`。
- `scripts/verify-assistant-recovery.mjs`：同一真实 deepseek-flash＋固定地图／供应商；完整原始结果含工具记录和源码 SHA256，位于 `evidence/assistant-recovery/`。迭代失败也保留，不混入最终样本统计。
- `tests/assistant-recovery-browser.mjs`：真实 Chrome、TripStore、端点和模拟模型／地图；24 项界面、保存、刷新可见时刻、撤回、停止恢复、取消及历史账目保留检查通过。
- 既有 `tests/scoped-preferences-storage-browser.mjs`：迁移、作用域、跨标签、旧结果、离线及写盘失败 7 项通过。
- 最终回归 650 项：648 通过、0 失败、2 项可选 CLI 完整性检查因本地 bridge 包缺失跳过；类型、构建、严格规格及 diff 检查通过。`docs/verification/assistant-recovery-2026-12-01/summary.json`。
- 最终同题两轮真实模型共 18/18；真实高德与模型的 `joint` 浏览器场景通过，17 次高德查询，接受后版本 1→2 并刷新读回，详见 `evidence/assistant-recovery/live-browser/joint.json`。
- 已同步 E03 与执行清单，报告生成器位于外层 `reports/manxing-version-comparison-20261201/build-assistant-recovery.py`，报告端口 56298、真实服务候选端口 48622。生产部署未改。
