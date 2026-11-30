# Spec Delta
## Purpose
让用户在同一天明确范围内连续讨论和修改多个活动，保留范围外安排及固定事项，并通过一个可核对的预览统一接受或取消，避免资料查询和正式行程写入混在一起。
## ADDED Requirements
### Requirement: Model led scoped draft
系统 SHALL 由模型根据原话与完整行程上下文选择工具，保存同一天明确范围的多项草案；查询介绍、照片和路线 MUST 保留草案且不提交正式行程。
#### Scenario: Revise one of two stops
- **WHEN** 用户调整两站，查询资料后只替换其中一站
- **THEN** 新预览保留另一项修改，正式行程在接受前不变。
### Requirement: Protected constraints and visible impact
系统 MUST 保留范围外活动、已完成事项、车票与预约，区分主动改变的地点、停留、顺序、交通和仅因重算变化的到达时刻；不可行时 MUST 给出具体冲突和需要用户选择的取舍。
#### Scenario: Ticket conflict
- **WHEN** 新活动造成晚于最晚到站时间
- **THEN** 返回原预约和车票时刻、预计到达及差额，不自行删站或牺牲缓冲。
### Requirement: Atomic acceptance
系统 SHALL 对完整草案进行版本与偏好校验，仅在明确接受时一次保存，并支持刷新读回和一次撤回；取消 MUST 关闭待接受草案。
#### Scenario: Stale preview
- **WHEN** 行程已修改或改期后接受旧预览
- **THEN** 拒绝提交并要求基于最新行程重新核算。
### Requirement: Immediate preview availability
系统 MUST 在回答结束、失败或停止后立即根据真实方案状态恢复按钮；新预览替代旧预览、取消关闭草案仍然有效。过期 SHALL 保留草案并提供更新核算，不能隐式接受。
#### Scenario: Successful streamed preview
- **WHEN** 新预览的流式回答正常完成
- **THEN** 当前对话立即可接受该预览，无需切换或刷新，保存后刷新读回并可撤回。
#### Scenario: Delegated indoor selection
- **WHEN** 用户委托下雨时挑选两处室内替换并给预览
- **THEN** 模型选择真实合适组合并联合核算；保护固定安排，不将假设描述为天气事实。
#### Scenario: Renew visible preview
- **WHEN** 用户主动重新核算，或预览过期及页面从后台/历史返回
- **THEN** 显示核算时间和有效状态，提供原草案重新核算；正式行程不自动保存，取消和被替代预览不可重新启用。
