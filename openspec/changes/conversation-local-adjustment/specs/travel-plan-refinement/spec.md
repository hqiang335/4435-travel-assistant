# Spec Delta
## Purpose
改善旅行助手的长任务完成率与后台交通更新体验，同时让偏好、照片和整段旅行日期能够在不破坏当前讨论、待接受预览及真实账目的前提下操作。
## ADDED Requirements
### Requirement: Recoverable execution
系统 SHALL 保存已取得的候选与预览，正常任务自动接续工具循环，去重重复查询，保留完整有效上下文与停止入口；失败 MUST 区分网络、供应商限流、超时与循环终止阶段。
#### Scenario: Final answer absent
- **WHEN** 已取得工具结果但循环没有最终回答
- **THEN** 自动基于已有结果补全回答，保留阶段结果供异常恢复。
### Requirement: Stable route refresh
系统 SHALL 在同一路段后台刷新时继续展示上次成功结果，显示更新状态，合并重复请求；失败 MUST 结束查询中并允许重试。
#### Scenario: Refresh fails
- **WHEN** 已有路线过期后网络失败
- **THEN** 保留带更新时间的旧路线与失败提示，不清空或无限重查。
### Requirement: Preference and photo interaction
系统 SHALL 在偏好各类别支持其他输入并保留500字上限，支持照片放大切换和返回；返回 MUST 保留聊天位置、讨论对象及方案。游览候选 MUST 排除无关公交站及附属设施并去重。
#### Scenario: Close photo
- **WHEN** 用户在待接受方案中看图并返回
- **THEN** 回到原聊天位置且仍可修改或接受同一方案。
### Requirement: Manual date shift and production entries
系统 SHALL 支持保持天数的整段改期，保留真实账目日期与金额，更新天气交通并废止旧预览；正式界面 MUST 移除规则调整、失败模拟与下雨演示入口。
#### Scenario: Reschedule with expenses
- **WHEN** 用户改期已有真实支出的旅行
- **THEN** 活动日期整体平移、天数不变，账目日期金额不变，提醒用户核对预约车票。
### Requirement: Foreground current location
系统 SHALL 使用现有地图定位按钮，在用户操作并授权后显示蓝点、精度和更新时间；居中 MUST 保持当前缩放。前台更新，拖动解除跟随，关闭停止更新；拒绝/超时/不可用 MUST 结束加载并允许重试与手动选点。
#### Scenario: Drag while located
- **WHEN** 用户定位成功后拖动地图
- **THEN** 新定位只更新蓝点，不拉回视角；再次点击定位仅重新居中和跟随，不缩放。
### Requirement: Position based recommendations
系统 SHALL 由模型按需调用授权位置、真实周边和路线工具，结合偏好，固定本轮位置快照；未定位时提供授权/手动选点入口。精确位置 MUST 临时使用，不默认持久化到聊天、Trip、账目或分享。
#### Scenario: Different trip city
- **WHEN** 当前授权位置与正式行程城市不同
- **THEN** 基于位置所在城市推荐与核算路线，正式行程和待接受草案保持不变，展示检索中心。
#### Scenario: Remaining production demo
- **WHEN** 用户打开欢迎页或更多菜单
- **THEN** 不显示成都两日慢游入口；已有行程不删除。
#### Scenario: Existing position before natural question
- **WHEN** 地图已有设备位置或手动点，用户自然提问附近推荐或点找附近
- **THEN** 模型按需取得该位置快照，在同一回答直接推荐，不重复要求定位；普通聊天不携带精确坐标。
#### Scenario: Repeated nearby query after moving
- **WHEN** 设备位置更新、用户改选地图点或切换位置来源，再次要求找附近
- **THEN** 新轮先核对当前不含坐标的位置版本，再读取本轮位置快照并检索，不把上轮结果直接当作新结果；位置不变也核对并查询。旧卡片与路线保持其原快照，旧地点介绍继续引用原地点，正式行程和待接受方案不变。
#### Scenario: Manual center and device switch
- **WHEN** 手动选点超过两分钟后拖图并点定位按钮
- **THEN** 保持缩放回到该手动点，不启动设备定位；只有显式切换成功才替代手动点，失败保留手动点。
#### Scenario: Update failure after success
- **WHEN** 成功后更新超时或转换失败
- **THEN** 保留仍新鲜的上次位置并标明失败和时间，有限恢复；过期位置不可冒充实时点，关闭后迟到回调不得复活。
