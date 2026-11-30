# Proposal

## Why
用户已验收的 A04/A05、和风天气与时间选择器尚未进入含 AI 的 main；需要一个共同验收版本。需求以本次用户明确授权为准，关联 [E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b) 与执行清单；两页本轮读取均返回404，无法同步，以仓库和当前会话为依据。

## What Changes
- 在 main 1f8bcc3 上整合 PR44 及本地已验收天气、时间功能，保留真实地图、父子地点和 AI 交互。
- 统一手动与 AI 的固定安排和最晚到达时限，开始时间缺失时不猜午夜。
- 两类分享排除账目预算，保留层级；本机删除与消费保留语义一致。
- 发布原 A 固定站点。票务 PR47 和暂停的转室内样例不在本轮范围。

## Capabilities
### New Capabilities
- `trip-workbench`: 固定安排、交通比较、实付与删除、独立分享、天气与按行程日期选时的整合行为。
### Modified Capabilities
无；既有 Agent 接受、撤回、版本及记忆契约继续生效。

## Impact
public/demo、天气服务和 Worker 路由、AI 时钟校验、浏览器本机 schema2 与 Sites 配置；不覆盖原脏工作区，不合并 main。
