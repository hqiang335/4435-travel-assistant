## ADDED Requirements

### Requirement: Grounded edit references
系统 SHALL 解析已核对候选的唯一简称和同日活动的无歧义引用，合并同一草案的多项修改。新增活动可引用草案中新活动的位置；固定、范围外、账目及版本保护保持生效。

#### Scenario: Two selected meals
- **WHEN** 已展示“宽席·我家小院（熊猫基地店）”与“陈有才江湖菜（太古里店）”，用户说“午餐选宽席、晚餐选陈有才”
- **THEN** 分别认定两餐选择，使用已核对的真实 ID，替换对应空档并联合预览，保留所有景点

#### Scenario: Ambiguous branch or unselected suggestion
- **WHEN** 简称对应两个分店，或用户只是比较两家店
- **THEN** 澄清分店或继续比较，不能擅自加入任意一家

#### Scenario: Revision with an intervening read
- **WHEN** 先改两站，随后查路线，再只修改第二站时长
- **THEN** 原草案第一站改动保留，查路线不接受或取消；最终预览区分主动修改和派生时刻

### Requirement: Independent reserved meal controls
没有确定门店的午晚餐 SHALL 作为独立可操作的行程卡片和预览行展示，支持调整时长、最早时间、相邻位置和移除；不使用虚构地点，不计入景点序号，交通接驳在餐段结束后计算。

#### Scenario: Reserved lunch and dinner
- **WHEN** 已接受含午晚餐空档的方案
- **THEN** 今日、地图侧栏和预览各显示独立餐段；编辑、刷新后保存相同，选店后对应空档由真实餐馆活动替代

### Requirement: Revision lifecycle regression
系统 SHALL 对同一多轮旅程验证取消、停止恢复、五分钟过期与重算、明确接受、原子保存、刷新读回、版本签名校验及撤回，并保持历史费用日期与金额。

#### Scenario: Stale or forged acceptance
- **WHEN** 提案过期、已经取消、版本不一致或签名内容被修改
- **THEN** 拒绝提交且保留正式行程，允许从最新条件重算后重新明确接受
