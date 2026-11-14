# trip-entry Specification

## Purpose

让首次使用的游客从自己选择的城市和日期开始真实旅行，并让已有用户继续访问原行程。示例内容和真实安排保持可辨认，转换、分享与失败操作均保护原始存档。

## Requirements

### Requirement: Explicit first trip
系统 SHALL 在无存档时显示创建旅行入口，不自动保存带旧日期、已完成事项或模拟交通的成都行程。

#### Scenario: Fresh browser
- **WHEN** 无本机存档且无分享参数的浏览器打开应用
- **THEN** 显示新建入口，用户提交城市日期后保存空的真实行程，交通可使用实时接口

### Requirement: Preserve existing and shared plans
系统 SHALL 恢复 schema 2 与旧迁移行程的活动、版本、日期、固定项、费用和撤回记录，保持只读分享不可写，损坏资料不可被默认行程覆盖。

#### Scenario: Existing trip and share
- **WHEN** 打开旧存档、切换两个行程或打开只读分享
- **THEN** 各自状态正确恢复，切换不丢手选交通，只读操作不会修改原存档

#### Scenario: Broken storage
- **WHEN** 读取或保存失败
- **THEN** 保留原资料并提供恢复反馈，不声称保存成功

### Requirement: Reviewed sample conversion
系统 SHALL 明示示例模式，提供核对真实地点后另存旅行的路径，保留原始示例并要求确认日期和需替换的模拟位置。

#### Scenario: Convert mixed sample
- **WHEN** 用户转换含真实 POI 引用和模拟午餐／住宿的示例
- **THEN** 展示全部活动对应关系，仅已核对地点可进入新计划，未匹配项目可搜索替换或由用户明确不带入，原存档不变
