# Spec Delta

## ADDED Requirements

### Requirement: Main flow understands the delivered answer
系统 SHALL 在专家攻略与补查结果交付前，由主流程阅读完整候选正文及其来源，保留有用标题、列表和表格，只按问题补齐、合并及局部改写。对用户自然说明来源和具体限制，避免内部“供应商资料”措辞及重复入口；实际交付内容 SHALL 进入当前会话的后续上下文，不能只保存未经整合的平台原文或短摘要。

#### Scenario: Guide and missing fare in one question
- **WHEN** 飞猪返回适用攻略但未提供票价，定向页面读取取得展示价
- **THEN** 最终正文保留攻略有用布局并补入相应票价，主流程阅读这份完整整合稿，集中说明日期缺口，后续可引用相同攻略与票价继续比较

#### Scenario: Long guide and followup
- **WHEN** 攻略的重要后半段超过旧工具摘要长度，用户继续问其中的看点或据此调整行程
- **THEN** 主流程能读取实际交付的后半段及来源；建议仍与正式行程区分，改程继续遵循预览、明确接受、保存与撤回流程

#### Scenario: Review cannot finish
- **WHEN** 完整综合阅读失败或请求取消
- **THEN** 不报告已完成通读，不把未完成的整合稿或新偏好写成已确认上下文；已有来源与可读部分保持可追溯

### Requirement: Research improvements preserve agent decisions and edits
资料读取与整合 SHALL 保留主 Agent 根据原话、实际上下文和工具观察作出的选择与协调结果，不把已授权修改退化为只返回攻略、重复核验或重复确认。修改与保存沿用既有预览和接受契约；已接受结果须实际写入并读回。

#### Scenario: Contextual modification after advice
- **WHEN** 游客依据刚才的攻略要求保留某些看点、缩短停留或调整另一日，其他条件照旧
- **THEN** 主流程解析对应地点、日序和时长，协调所需工具完成修改预览，保留未要求变化的项目，不重新询问已经明确的条件

#### Scenario: Delegate a decision and accept it
- **WHEN** 用户把备选取舍交给 Agent，随后明确接受唯一当前预览并要求更新行程
- **THEN** Agent 给出实际选择及理由，保存动作使用该预览，刷新后地点和时刻一致；整合答案不能恢复未选择的备选或声称尚未执行已完成动作
