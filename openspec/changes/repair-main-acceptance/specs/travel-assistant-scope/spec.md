## Purpose
限定旅行助手服务于出行规划、目的地、交通、餐宿、旅行费用及应用操作；结合已有旅行对话理解简短追问，避免变成通用任务助手，且不影响用户正式行程或待接受方案。
## ADDED Requirements
### Requirement: Travel domain boundary
助手 SHALL 拒绝无关通用任务，保留旅行与应用使用问答，依据上下文理解省略的旅行追问。
#### Scenario: Unrelated task
- **WHEN** 用户要求写无关代码或作业
- **THEN** 简短说明可协助旅行事项，不执行工具、不修改行程
#### Scenario: Contextual followup
- **WHEN** 推荐餐馆后用户说第二家贵了，换一家
- **THEN** 按旅行上下文继续检索而非拒绝
