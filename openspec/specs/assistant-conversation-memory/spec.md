# assistant-conversation-memory Specification

## Purpose

让游客从任一主页面持续与助手讨论当前旅行，跨刷新保留会话、明确偏好和相关约束。不同旅行、日期和地点的上下文可追踪，用户能纠正和忘记所保存的信息。

## Requirements

### Requirement: Persistent global conversation
系统 SHALL 提供常驻助手入口、历史切换、草稿与滚动恢复，当前选点可变化且明确指定 DAY 优先于卡片上下文。

#### Scenario: Reopen and refresh
- **WHEN** 用户关闭助手、查看地图地点、重开或刷新
- **THEN** 同一会话与未发送草稿可恢复，当前旅行和日期可辨认，手机输入区域不遮挡消息

### Requirement: Scoped editable memory
系统 SHALL 用有来源和版本的条目保存明确约束，区分旅行与全局范围，并支持纠正、关闭与忘记；摘要不替代最新 Trip。

#### Scenario: Long conversation
- **WHEN** “不要火锅、这站保留上午”之后继续超过六轮再优化当天
- **THEN** 这些约束仍生效，“这次80元”不成为其他旅行的永久预算

#### Scenario: Forget and stale summary
- **WHEN** 用户忘记一个偏好后旧摘要任务才结束
- **THEN** 旧任务不得恢复该偏好，后续查询不再将它作为约束

### Requirement: Truthful conversation persistence
系统 SHALL 幂等迁移原会话，保存事件、摘要与真实运行状态；拒绝或失败的提案不能写成已安排行程。

#### Scenario: Interrupted run and storage failure
- **WHEN** 请求被取消、刷新中断或保存失败
- **THEN** 已完成消息可恢复，未完成状态可识别及重试，未实际持久化时不声称已经记住

### Requirement: Readable actionable responses
系统 SHALL 将正文、地点、路线、提案及依据按清楚层次呈现，支持地图联动，进度由实际执行事件产生。

#### Scenario: Rich answer
- **WHEN** 助手返回候选、乘车步骤或调整建议
- **THEN** 先回答用户决策，展示少量有差异的建议与动作，无裸 Markdown、无依据的排名或伪造检查记录
