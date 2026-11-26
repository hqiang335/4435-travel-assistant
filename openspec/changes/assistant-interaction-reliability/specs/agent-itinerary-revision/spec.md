## ADDED Requirements
### Requirement: Targeted duration without lock operations
系统 SHALL 允许对未完成活动定向修改停留，无须解锁；仅改变目标时长，保持日期、顺序、开始时间、车票、预约时限、账目和其他活动字段，复算完整当天交通及后续时间。通用重排保留真实时间锚点；返程缓冲通过返程安排编辑。
#### Scenario: Extend a hotel stay
- **WHEN** 用户要求已设置到店时间的酒店多停留一小时
- **THEN** 从原停留加 60 分钟，保留到店与最晚到店，完整预览；冲突时不提交并解释冲突
#### Scenario: Accept and reload
- **WHEN** 用户接受通过验证的提案并刷新
- **THEN** 保存后读回一致，版本增加，可撤回；过期版本或偏好变化拒绝旧提案
#### Scenario: Legacy unlocked arrangement
- **WHEN** 打开有旧锁定字段或解锁残留时间的行程
- **THEN** 不要求重新解锁，保留实际安排时间与消费，直接编辑

### Requirement: Complete add and replace task
系统 SHALL 区分检索中心、插入前后活动、被替换活动、新目的地及其停留。新增与替换保留其他活动字段和顺序，确定性复算交通与时间后给出预览；只有明确接受后才保存。
#### Scenario: Add a cafe after hotel
- **WHEN** 用户要求在酒店附近找咖啡馆并加在酒店之后、公园之前，停留二十分钟且酒店不变
- **THEN** 以酒店检索咖啡馆，仅新增一站，二十分钟作用于新咖啡馆；新对话或讨论酒店均不得误改酒店
#### Scenario: Replace using an existing activity alias
- **WHEN** 用户说不想去某行程景点，指定另一地点或要求搜索候选替换
- **THEN** 从正式行程绑定原活动，否定语气及句末助词不成为目的地；其他地点和停留保持
### Requirement: Continue or cancel pending changes
系统 SHALL 保留待处理任务的操作、位置、条件及候选身份，允许选择候选和修改条件；取消只取消该任务，不能触发新重排。
#### Scenario: Choose first candidate
- **WHEN** 新增或替换因目的地歧义展示候选后用户说第一个
- **THEN** 使用实际展示的第一候选继续原操作和条件，不重复无效澄清
#### Scenario: Explain conflict and cancel
- **WHEN** 新增无法满足返程最晚到达且用户询问选项或取消
- **THEN** 给出预计到达、最晚时刻、超出分钟数和可选方案；未获同意不放松限制，取消后正式行程不变
#### Scenario: Refresh accepted addition
- **WHEN** 用户接受新增并查看地图或刷新
- **THEN** 列表、交通、时间、地图编号和读回数据一致，不被原推荐名称标记遮盖

### Requirement: Model-led tool execution
系统 SHALL 由模型结合当前请求、正式行程和相关会话选择查询与预览工具，不再通过关键词覆盖模型决定的操作。工具只读或生成预览；正式保存仍由用户接受后完成。
#### Scenario: Introduce after a saved change
- **WHEN** 新增已经保存后用户问地点介绍
- **THEN** 回答介绍，不继承旧新增操作，不再要求重选原起点
#### Scenario: Optimize modes and fixed appointments
- **WHEN** 用户优化有手动／车票时限的当天路线
- **THEN** 保留地点、停留、交通方式及真实时限，复算完整当天并给预览；无更好方案不虚称节省
