## ADDED Requirements
### Requirement: Enter the workspace and remove a stop directly
系统 SHALL 在首次入口直接提供创建旅行的主操作，并在今日页和地图的可编辑站点上提供可撤回的移除操作。
#### Scenario: First visit
- **WHEN** 本机尚无行程或对话
- **THEN** 首屏提供品牌、简洁标题和创建入口；无长期偏好或历史控件
#### Scenario: Remove a stop
- **WHEN** 用户从站点卡移除可编辑安排
- **THEN** 时间线与地图同步、附近的区域子项和已记支出保留；支持刷新读回、撤销和重做
#### Scenario: Responsive cards and controls
- **WHEN** 站点没有照片或照片加载失败，或桌面按钮贴到窗口边缘
- **THEN** 占位符在正方形内居中，旅行助手标签保持单行，紧凑工具栏保留可操作的间距

### Requirement: Optional daily ending time
系统 SHALL 默认不设置每日结束时间，允许用户后续指定或清除各日结束时间，保留旧有明确数值，所有排程路径遵守相同约束。
#### Scenario: Add without a deadline
- **WHEN** 新建行程未填写结束时间并添加结束晚于 18:00 的活动
- **THEN** 不因旧默认时间拒绝保存，刷新后空限制和活动均保留
#### Scenario: User chooses a deadline
- **WHEN** 用户设置或清除某天结束时间
- **THEN** 已设限制生效、清除后解除，保存支持读回与撤回，仍不能跨越当天日界线

### Requirement: Change the dates of a saved trip
系统 SHALL 允许在原行程内整体平移日期及增减末尾空白日，按行程日保留活动、每日时间、固定安排与支出，并支持刷新和撤回。
#### Scenario: Reschedule without recreating
- **WHEN** 用户修改出发日并保存
- **THEN** 默认保留旅行天数，所有日期随之更新，原行程 ID 与每一天内的安排保留
#### Scenario: Shortening would discard data
- **WHEN** 被缩短的末尾日期含活动或支出
- **THEN** 显示占用的行程日，保留原行程及可编辑的表单
### Requirement: Reorder activities directly
系统 SHALL 支持在当天列表及地图行程面板以鼠标、触摸和键盘调整同级行程顺序，保留景区归属并检验固定时刻。
#### Scenario: Move a scenic area or an activity within it
- **WHEN** 用户将区域整体拖至另一站前后，或拖动区域内一站至同区域另一站前后
- **THEN** 前者携带所有子项，后者仅改变区域内顺序，重新计算交通与时间并支持持久化及撤回
#### Scenario: Invalid or cancelled move
- **WHEN** 用户取消移动，或放置位置跨越层级或造成已设时间冲突
- **THEN** 不写入新版本并保留原安排

#### Scenario: Direct manipulation with continuous feedback
- **WHEN** 用户抓住卡片经过同级安排并松手
- **THEN** 卡片轻微抬起且跟随指针，同级安排连续让位，一次松手提交一次排序，等待交通核验与重绘时保持视觉位置
#### Scenario: Ordinary tap, scrolling and reduced motion
- **WHEN** 用户轻点手柄、滑动浏览，或启用减少动态效果
- **THEN** 轻点不打开排序菜单，普通滑动滚动列表，减少动态效果时可直接排序并省略装饰过渡

### Requirement: Undo and redo itinerary edits in sequence
系统 SHALL 支持按行程连续撤销、重做近 50 次已保存修改，并在今日页提供依次排列的撤销与重做按钮。

#### Scenario: Restore multiple edits across sessions
- **WHEN** 用户连续撤销改期、排序、记账或已接受的建议，然后刷新或切换行程后返回并重做
- **THEN** 每次操作准确移动一步，以递增版本保存，地图与列表反映当前状态，空的一侧按钮禁用

#### Scenario: Edit after undo
- **WHEN** 用户撤销后提交另一项有效修改
- **THEN** 新编辑可被撤销，原重做分支清空，取消表单、失败的写入和单纯查看不清除历史

#### Scenario: Keyboard and read-only use
- **WHEN** 用户在可编辑行程按 Ctrl+Z、Ctrl+Y 或 macOS 的 Cmd+Z、Cmd+Shift+Z
- **THEN** 每次执行对应的一步操作，文字输入保留系统撤销，分享快照无法修改
