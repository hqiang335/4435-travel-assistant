## ADDED Requirements

### Requirement: Goal driven planning conversation
助手 SHALL 结合正式行程、上下文、明确偏好和本轮委托决定追问、查询或预览。追问只围绕影响结果且尚未确定的条件；用户委托合理取舍时允许提出有依据的方案，不得以无关工具前置条件要求用户补做任务。

#### Scenario: Empty single day
- **WHEN** 成都单日空白行程收到“帮我做旅游攻略”，兴趣、节奏尚未说明
- **THEN** 利用已知城市日期，给出简短且有选择价值的偏好问题；不要求选择两个已有日期，不擅自保存

#### Scenario: Sufficient preferences and delegated choice
- **WHEN** 用户已说明偏好并要求助手决定路线、估计游玩时长
- **THEN** 主模型使用这些条件检索并联合核算预览，说明主要取舍，不反复追问已授权估计的分钟数

#### Scenario: Repair preserves an explicit quantity
- **WHEN** 用户要求选三站，或将两站换成两个室内场馆，工具反馈需要修正位置或时间
- **THEN** 修复不能擅自减为两站或新增第三个替换场馆；用户明确改成两站时可更新该目标

#### Scenario: Hypothetical rain with a concrete request
- **WHEN** 用户说“假设下午下雨，请帮我选两处室内地点替换下午，上午预约保持”
- **THEN** 可生成保留预约的条件预览；不得声称已经获得真实天气预报或已经保存

#### Scenario: Read only boundary
- **WHEN** 用户要求只讨论假设、先不要改或仅查资料
- **THEN** 不产生替换当前草案的提案，不接受或取消已有草案

### Requirement: Repairable tool selection
助手 SHALL 在工具选择或引用不适用时获得具体修复信息并在预算内重新选择；不得重复相同失败直到耗尽并把内部错误当作用户的新要求。

#### Scenario: Wrong multi day operation
- **WHEN** 单日规划被误送到跨日比较工具
- **THEN** 工具不执行，主模型改用偏好讨论或同日预览；不向用户输出“至少两个已有日期”作为完成任务的条件
