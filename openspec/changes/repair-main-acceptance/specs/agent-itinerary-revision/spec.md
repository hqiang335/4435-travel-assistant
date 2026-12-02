## ADDED Requirements
### Requirement: Independent unresolved meals
午晚餐预留 SHALL 作为独立活动，支持移动、改时长和删除；选定餐馆补全同一餐，不重复保留空档时长。未选门店不得伪造坐标或已核验接驳。
#### Scenario: Fill a reserved lunch
- **WHEN** 一小时午餐待定，用户选定具体餐馆
- **THEN** 同一餐段变为该餐馆的一小时活动，后续真实接驳重新核算
#### Scenario: Legacy meals
- **WHEN** 打开旧版附着餐段行程
- **THEN** 转换为独立餐段，保留账目和其他活动
### Requirement: Current preview lifecycle
系统 SHALL 仅允许当前有效预览接受；新预览、取消新增、行程变化及核算过期均须正确使旧预览失效。预览不得附带已有整套行程地点卡片。
#### Scenario: Supersede and cancel
- **WHEN** 新预览替代旧预览后取消新增
- **THEN** 旧预览不能接受，正式行程未被写入
#### Scenario: Accept refresh and undo
- **WHEN** 用户接受有效预览后刷新并撤回
- **THEN** 保存结果和撤回结果分别保持完整一致，账目保留
