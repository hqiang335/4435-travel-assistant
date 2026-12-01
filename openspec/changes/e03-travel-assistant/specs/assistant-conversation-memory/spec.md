# Spec Delta

## Purpose

让游客从任一主页面持续与助手讨论当前旅行，跨刷新保留会话、明确偏好和相关约束。不同旅行、日期和地点的上下文可追踪，用户能纠正和忘记所保存的信息。

## ADDED Requirements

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

### Requirement: Reviewed explanations of itinerary changes
系统 SHALL 对照正式行程、已审预览和资料复核主模型撰写的综合说明。

#### Scenario: Explain a checked day or compare restaurants without saving
- **WHEN** 主模型将行程预览、沿途餐馆或交通资料合成一段说明
- **THEN** 正文按正式行程、含最后餐段的整日时长和审过的资料复核。仅比较门店时将候选写成备选，营业时间须有相应分店依据。复核失败时仍可展示已核算的预览和已审资料。

### Requirement: Itinerary topic navigation
系统 SHALL 按实际行程的日期与站点列出讨论对象，支持在每个对象下恢复或创建独立对话。

#### Scenario: Switch conversations by itinerary stop
- **WHEN** 用户展开「正在讨论」，选择另一天的景点，然后切回原景点
- **THEN** 目录显示整段旅行、每一天和当天各站。选择后打开该站最近的对话，首次访问可直接提问。已有消息、草稿和待接受方案随各自对话恢复。两天安排同一地点时，提问使用选中那次游览的日期

#### Scenario: Start another conversation about the same visit
- **WHEN** 用户已经选中某站，点击「新对话」，然后从历史打开原对话
- **THEN** 新会话使用同一个讨论对象，旧会话的消息与草稿仍能读回。打开目录、切换或新建会话均从本地读取，搜索其他地点只在用户提交搜索时请求地点服务
