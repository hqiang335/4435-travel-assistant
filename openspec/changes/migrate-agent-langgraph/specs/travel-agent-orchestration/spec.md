# Spec Delta

## Purpose

让慢行助手的咨询、工具委派和行程变更通过可检查的状态转换运行，并在切换模型接入层后保持已有保护、资料边界和浏览器的使用方式。

## ADDED Requirements

### Requirement: Explicit agent execution
系统 SHALL 使用 LangGraph 控制执行路径，使用 LangChain 调用模型与绑定工具。在只读、改程、预算用尽和用户确认时返回对应交付物。

#### Scenario: Read and change in one request
- **WHEN** 游客要求照顾老人并把午餐及坐下休息排入正式行程
- **THEN** 查询结果回到排程与检查，返回可接受预览或具体冲突；用户确认时独立校验并写入。

#### Scenario: Scoped read or interrupted tool
- **WHEN** 游客只问选中地点的资料，或供应商失败、请求取消、模型超出步骤预算
- **THEN** 只用允许的地点、工具和依据，并结束或说明缺口，保护当前正式行程。

### Requirement: Observable parity
系统 SHALL 对照 4176 记录工具与来源、时间表、确认读回和撤回，区分真实接口、受控回放与尚待验证的行为。

#### Scenario: Confirming a departure change
- **WHEN** 游客把九点出发改到八点半并接受当前预览
- **THEN** 后续时间随真实路线重算，刷新后地图和列表一致，重复提交不能再次写入，撤回可恢复原时间。
