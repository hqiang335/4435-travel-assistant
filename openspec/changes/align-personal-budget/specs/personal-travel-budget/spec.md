# Spec Delta

## Purpose

让旅行者自主决定是否设置个人预算，始终能分清已付份额、整趟上限和每餐餐标。保留旧金额而不把历史默认值误当用户要求，支持随时纠正与撤回，费用信息帮助取舍而不擅自限制日程。

## ADDED Requirements

### Requirement: Optional explicit personal cap
系统 SHALL 默认不设置个人预算，明确上限覆盖整趟旅行中记入的个人实付份额；留空和明确零元不同。每人每餐参考上限独立保存，非法金额不得覆盖原存档。

#### Scenario: New and cleared cap
- **WHEN** 用户新建旅行，或清空此前设置的个人上限后保存
- **THEN** 费用页显示预算未设置，不展示虚假的零元上限或使用率；清空不影响餐标、活动和记账

#### Scenario: Zero and cents
- **WHEN** 用户明确输入零元或带两位小数的有效上限
- **THEN** 保存该准确金额，零元支出增加后显示超支；负数、非有限数或超过两位小数的金额不能保存

### Requirement: Preserve uncertain legacy budgets
系统 SHALL 保留没有用户确认来源的旧预算原值，标示待确认，确认或清空前不得用它展示有效预算进度或约束助手。

#### Scenario: Old six hundred
- **WHEN** 打开含预算 600、无来源的旧存档
- **THEN** 保留 600 及原活动和账目，显示旧预算待确认；用户可明确确认相同金额、改值或清空

### Requirement: Actual personal spending progress
系统 SHALL 仅用实际记录中我的分摊份额计算预算剩余和超支，金额计算精确到分；未知份额单独提示，行程预计费用独立展示，不抵扣上限，不阻断合法改程。

#### Scenario: Split and overrun
- **WHEN** 两人均摊 100 元而个人上限为 20 元，行程另有预计费用
- **THEN** 我的实付为 50 元、超支 30 元，预计金额不混入；仍可查看并接受不违反固定预约的完整当天调整

#### Scenario: Accept refresh and undo
- **WHEN** 用户明确接受超预算情况下合法的完整当天调整，或保存预算修改
- **THEN** 校验版本并实际保存，读回和刷新保持一致；撤回恢复前一份完整状态，不丢账目、固定项或手选交通；过期提案继续拒绝

### Requirement: Budget aware conversation without invented units
系统 SHALL 仅将已确认预算视为明确总额，未设置或待确认时仍可给出有依据的草案。不得将整趟、每日或多人金额擅自转换成每人每餐上限；选餐优先使用用户明确本轮餐标或独立保存的餐标。

#### Scenario: Unknown budget draft
- **WHEN** 预算未设置或旧值待确认，旅行者要求先按公园和老街兴趣推荐一天
- **THEN** 助手继续给出可讨论安排，不声称预算 600，也不以预算未填拒绝起草

#### Scenario: Independent meal cap
- **WHEN** 整趟上限为 1000 元而餐标为每人每餐 100 元，用户要找附近吃的
- **THEN** 推荐按餐标和真实价格资料筛选，不用整趟金额替代餐标；每日或多人金额缺口径时仅追问相关单位

### Requirement: Budget privacy and recovery
系统 SHALL 让预算变更沿用现有持久化、冲突与撤回机制，分享快照不携带私人预算、确认来源、餐标或账目；只读分享保留日程但不暗示有效零元上限。

#### Scenario: Shared plan
- **WHEN** 用户分享含个人上限和消费记录的行程
- **THEN** 分享及复制所得行程中预算未设置，私人预算与账目不可见，原存档不变
