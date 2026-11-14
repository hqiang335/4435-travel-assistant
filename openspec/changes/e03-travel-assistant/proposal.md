# Proposal

## Why

旧示例默认入口遮蔽已合并的真实交通功能，地点助手缺商业字段、完整日程和持续约束，用户的查店、导航与 DAY1 重排请求因而无法完成。本变更依照 [E03 当前计划](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b)（2026-11-14 四角色与记忆修订）从 E03.0 到 E03.5 逐条实现、截图与复验。

## What Changes

- 首次使用明确创建真实行程；恢复旧计划，示例经可见核对后转为新行程，保留原存档。
- 补齐高德商业字段、分类检索、景区归属、参数缓存和公交详细步骤。
- 常驻 AI 入口、全行程上下文、结构化卡片、会话恢复与可管理的分层记忆。
- Coordinator、Researcher、Planner、Reviewer 按需协作；真实工具进度、限定一次修复与受控提案保存。
- 每阶段保留真实调用、截图、失败修正及 Notion 状态；未完成能力不标通过。
- 第二轮反馈：指定门店按名称／分店解析，不以附近其他景点代替；景区归组支持可追溯父级链及明确场内地址，第一站要求进入确定性校验，并扩展多地点测试后提交 PR。

## Capabilities

### New Capabilities

- `trip-entry`: 首次创建、旧存档与示例转换、只读分享及版本来源。
- `place-discovery-navigation`: 分类发现、真实 POI 商业资料和具体导航。
- `assistant-conversation-memory`: 全局会话、上下文、持久记忆与用户管理。
- `agent-itinerary-revision`: 任务规划、角色协作、双层评审、接受保存与撤回。

### Modified Capabilities

无既有 OpenSpec 主规格；现有运行能力通过回归保护。

## Impact

基线已执行 git fetch：origin/main=f02c60e，HEAD=2ce8c7c 包含 main。101 个原有已修改／未跟踪源文件和 diff 已备份至忽略目录 work/e03-baseline-20261114；不重置或清理已有改动。

主要涉及 public/demo 的入口、TripStore、助手与呈现，lib 的地点／路线／模型编排，API 与 Node 预览适配、测试和运行时技能。保留 Trip.schema 2 与现有手动编辑；E07 云端、E04 完整多日新建规划及天气／酒店报价仍由后续阶段承接。本轮使用真实高德和已配置模型验证，截图不代替独立用户验收。
