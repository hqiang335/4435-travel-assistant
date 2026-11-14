# agent-itinerary-revision Specification

## Purpose

让游客讨论并修改已有日程，通过按需角色协作、真实数据计算和双层审查得到可比较的提案。用户接受后系统实际更新并保存，失败、冲突和撤回均有确定结果。

## Requirements

### Requirement: Scenic area activity groups
系统 SHALL 把已有景区内新增的已确认子 POI 排进同一连续游览组，保留子地点独立坐标、停留和编辑能力。整日规划不得把景区与其子活动分散到不同路段。

#### Scenario: Tea break inside a park
- **WHEN** 行程已有人民公园，用户添加其内的鹤鸣茶社
- **THEN** 添加确认显示人民公园内休息，保存后列表与地图以父子层级展示，自动插入公园段并重算后续路线，而非直接追加到当天末尾

#### Scenario: One tap optimization
- **WHEN** 用户点击当天的一键优化顺序
- **THEN** 以完整当天和连续景区组生成可审查提案，接受后持久化并可撤回

#### Scenario: Named shop with an intermediate provider parent
- **WHEN** 用户指定新增太古里的方所书店，或手动加入后优化已有日程
- **THEN** 解析实际书店而非附近景点，结合父级链或明确场内地址归入太古里段；保存、刷新、地图与再次优化保持相同层级

#### Scenario: Nearby is not inside
- **WHEN** 地点只在景区附近、对面或以景区地铁站说明位置，或同名但位于另一城市
- **THEN** 不自动归入该景区，保留独立活动

### Requirement: Scoped planning with full itinerary
系统 SHALL 以最新完整目标 DAY 和明确用户目标生成执行计划及行程提案，默认保留全部已有选点、停留、固定与已完成事项及手选交通。

#### Scenario: Optimize DAY1
- **WHEN** 当前卡片是人民公园而用户要求优化包含至少四站的DAY1
- **THEN** 读取DAY1全部活动并比较真实路线，不把任务转成仅围绕公园的一篇攻略

#### Scenario: User specified first stop
- **WHEN** 用户要求第一站为当前行程的春熙路
- **THEN** 所有可接受候选必须以该站开始并保留其他活动和分组；若与固定事项冲突则指出冲突，不返回忽略要求的优化方案

### Requirement: Independent review and bounded repair
系统 SHALL 对可接受的行程提案执行确定性校验和独立 Reviewer，协调、推荐、规划、评审按需分工，最多进行一次共用预算内的修复。

#### Scenario: Planner and researcher feedback
- **WHEN** 午餐候选导致无法赶上固定预约
- **THEN** 反馈范围与最晚离开条件并定向补搜，复算后重新审查

#### Scenario: Failed review
- **WHEN** 提案删除未经授权的地点、硬条件不通过或预算耗尽
- **THEN** 不得生成可接受的成功提案，保留原行程并给出具体取舍，模型pass不能覆盖程序fail

### Requirement: Confirmed durable revision
系统 SHALL 在用户接受前仅展示差异，接受时检查提案归属、有效性、行程版本和相关约束版本，完整持久化后才报告成功。

#### Scenario: Accept and undo
- **WHEN** 用户接受重排、改停留或授权增换点
- **THEN** 列表、时间、地图与刷新后状态一致，撤回恢复前一份完整状态且不丢账目

#### Scenario: Concurrent or repeated acceptance
- **WHEN** 双击、重试、另一标签页更新、偏好改变或存储失败
- **THEN** 不重复应用、不覆盖新版本，失败保持可恢复并可重新生成

### Requirement: Measured product verification
系统 SHALL 保留真实执行的角色、工具、证据、耗时和用量，逐流程截图与参考比较；独立验收和模型／编排比较按实际完成状态报告。

#### Scenario: Release evidence
- **WHEN** 宣布某阶段已通过
- **THEN** 对应鹤鸣茶社、宽窄巷子或DAY1路径具备测试与截图证据，模拟数据、真实API和独立用户验收分别记录
