# Spec Delta
## Purpose
改善旅行助手的长任务完成率与后台交通更新体验，同时让偏好、照片和整段旅行日期能够在不破坏当前讨论、待接受预览及真实账目的前提下操作。
## ADDED Requirements
### Requirement: Recoverable execution
系统 SHALL 保存已取得的候选与预览，正常任务自动接续工具循环，去重重复查询，保留完整有效上下文与停止入口；失败 MUST 区分网络、供应商限流、超时与循环终止阶段。
#### Scenario: Final answer absent
- **WHEN** 已取得工具结果但循环没有最终回答
- **THEN** 自动基于已有结果补全回答，保留阶段结果供异常恢复。
### Requirement: Stable route refresh
系统 SHALL 在同一路段后台刷新时继续展示上次成功结果，显示更新状态，合并重复请求；失败 MUST 结束查询中并允许重试。
#### Scenario: Refresh fails
- **WHEN** 已有路线过期后网络失败
- **THEN** 保留带更新时间的旧路线与失败提示，不清空或无限重查。
### Requirement: Preference and photo interaction
系统 SHALL 在偏好各类别支持其他输入并保留500字上限，支持照片放大切换和返回；返回 MUST 保留聊天位置、讨论对象及方案。游览候选 MUST 排除无关公交站及附属设施并去重。
#### Scenario: Close photo
- **WHEN** 用户在待接受方案中看图并返回
- **THEN** 回到原聊天位置且仍可修改或接受同一方案。
### Requirement: Manual date shift and production entries
系统 SHALL 支持保持天数的整段改期，保留真实账目日期与金额，更新天气交通并废止旧预览；正式界面 MUST 移除规则调整、失败模拟与下雨演示入口。
#### Scenario: Reschedule with expenses
- **WHEN** 用户改期已有真实支出的旅行
- **THEN** 活动日期整体平移、天数不变，账目日期金额不变，提醒用户核对预约车票。
