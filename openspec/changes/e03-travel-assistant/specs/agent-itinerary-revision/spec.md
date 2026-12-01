# Spec Delta

## Purpose

让游客讨论并修改已有日程，通过按需角色协作、真实数据计算和双层审查得到可比较的提案。用户接受后系统实际更新并保存，失败、冲突和撤回均有确定结果。

## ADDED Requirements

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

### Requirement: Model-directed conversational tools and joint revisions
系统 SHALL 让主模型结合本轮上下文和实际工具结果继续选工具，按用户授权一次预览同日的多站修改，并支持继续讨论、修订和取消。

#### Scenario: Resolve and use a candidate
- **WHEN** 游客引用刚展示的第二个候选查询路线并要求用它替换午餐
- **THEN** 模型能读取候选、路线或核算结果，后续工具绑定同一真实地点，保留相应卡片，接受前正式行程不变

#### Scenario: Revise a joint preview
- **WHEN** 游客改两站停留，查看资料后单独追改第二站
- **THEN** 新预览保留第一站和范围外活动，列出主动修改及其他站顺延，只有当前草案可采纳；取消、过期、偏好或版本冲突可辨认，接受后可读回与撤回

#### Scenario: Continue using existing expertise
- **WHEN** 游客询问单景区攻略、餐馆推荐或将多个景点分配到数日
- **THEN** 原有专家正文、地点卡、住宿接驳与多日预览仍由对应工具生成，查询按需执行

#### Scenario: Amend a multi-day preview
- **WHEN** 游客在多日统筹的预览上说「沿用刚才两天的分配，只把第二天第一站改为 75 分钟」
- **THEN** 助手按预览中的日期和活动识别该站，保留其他日期的调整，展示可一次采纳的完整方案。接受前正式行程保持原版本

#### Scenario: Plan the saved day and amend it together
- **WHEN** 游客要求给当天原有景点安排停留、留午晚餐、指定每餐预算，随后要求更新行程卡并指定顺序和午餐门店
- **THEN** 主模型基于正式活动及既有草案安排各站，未选店也能预留用餐时段。指定分店后可在一次预览里合并顺序、时长和门店，保留晚餐和实际路线。旧方案失效，接受后今日、地图、刷新与撤回结果一致。固定活动、已付款、分组与日期限制在整份方案上生效。

#### Scenario: Accept the displayed preview in chat
- **WHEN** 游客看到当前有效的预览，并明确要求原样更新行程卡
- **THEN** 对话使用该预览的签名和旅行版本提交，成功读回后显示保存结果。若同一句还要求调整停留或换店，则先展示更新后的预览。

#### Scenario: Fill one meal under a per-person limit
- **WHEN** 已有每餐每人上限和两个用餐空档，游客指定一家餐馆用于午餐
- **THEN** 以同城分店的参考人均核对上限。符合条件时保留另一餐和原景点，报价超限或缺少价格时说明该分店的缺口，可继续使用空档。

#### Scenario: Refresh an accepted day after traffic changes
- **WHEN** 旅客接受时间表后刷新页面，同一路段返回不同的实时路况
- **THEN** 今日卡和地图仍显示接受时的计划时间，同时显示新查的交通估算。修改活动、接驳方式或日期时重新核算，并用当前路线检查固定预约能否赶上。

#### Scenario: Scope a day update before researching individual venues

- **WHEN** a traveler asks to adapt an existing day to their companions, including a nearby lunch, lunch rest and an afternoon on-site break
- **THEN** the assistant interprets the whole request, looks up per-stop duration evidence, checks venue identity and location, and returns one reviewed preview or a specific scheduling conflict. A venue lookup alone cannot satisfy the request. Acceptance persists the same timetable, including the break. Advice without edit authority leaves the itinerary and pending draft intact.

#### Scenario: Preserve visit lengths when the traveler assigns each day

- **WHEN** a traveler asks to split existing stops over two dates, names each day's stops in order, and explicitly retains their durations
- **THEN** the preview and acceptance check use the requested dates and stop order with the saved durations. An existing fixed appointment or date lock that prevents the move is identified before acceptance.

#### Scenario: Change the day's departure in chat

- **WHEN** a traveler asks to start a specified day earlier or later, including when adopting a previously suggested time
- **THEN** the assistant previews the old and new day start and recalculates visits, transfers and fixed appointments. Confirmation saves the same day setting and timetable to the list and map. Reloading retains them and undo restores the prior trip.

#### Scenario: Distinguish a departure edit from a clock mentioned in conversation

- **WHEN** the traveler asks for advice only, mentions a meal or appointment time, or requests a day start that conflicts with a fixed visit or the day's end
- **THEN** the assistant preserves the official start. A conflicting edit identifies the constraint and can be revised in chat.
