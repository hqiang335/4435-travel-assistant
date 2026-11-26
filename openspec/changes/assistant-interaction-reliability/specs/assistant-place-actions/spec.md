## ADDED Requirements
### Requirement: Explicit place actions and stable discussion
系统 SHALL 区分地点详情、排入表单和路线查询；讨论范围仅在用户主动选择后改变，并支持整程、单日、当日活动及搜索地点。
#### Scenario: Add a recommendation
- **WHEN** 用户点击推荐的排入行程
- **THEN** 直接显示日期、停留、类型及交通表单，保留原讨论范围
#### Scenario: Route selection
- **WHEN** 用户点击查路线
- **THEN** 明示起终点、出发时间与方式，支持行程或搜索起点；同点不查询，未指定方式不默认为步行
#### Scenario: Open another detail
- **WHEN** 用户查看另一地点详情
- **THEN** 原讨论范围不被静默替换，新的路线操作不沿用上一轮改程意图

### Requirement: Ask about unaccepted candidates
系统 SHALL 在候选、待接受预览和正式行程阶段均允许介绍、查路线和比较地点；工具使用实体ID并提供地点卡片。
#### Scenario: Ask before accepting
- **WHEN** 用户尚未接受咖啡馆新增预览并问“刚才推荐的这家店怎么样”
- **THEN** 读取该店资料回答，不要求加入或切回酒店，原行程与待接受预览保持
#### Scenario: Explicit third candidate
- **WHEN** 用户选择第二或第三个实际候选
- **THEN** 绑定对应ID，保留位置条件，预览体现所选地点
### Requirement: Editable trip preferences and stable reading
系统 SHALL 提供可选的景点兴趣、餐饮口味与忌口、消费档位或餐饮人均、游览节奏和备注表单，按当前旅行保存、修改、清空并在刷新及新对话中读取。
#### Scenario: Save without recommending
- **WHEN** 用户填写偏好并保存
- **THEN** 面板显示所存值，不自动推荐或修改行程，推荐查询可使用该偏好，账目不变
#### Scenario: Switch discussion while reading
- **WHEN** 用户在会话中切换讨论地点或开关偏好面板
- **THEN** 保持阅读锚点，不跳到第一条消息
