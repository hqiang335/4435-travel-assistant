## ADDED Requirements
### Requirement: Immediately visible history
系统 SHALL 在任意对话滚动位置打开历史时直接显示列表，关闭历史后恢复原阅读位置和草稿。
#### Scenario: Long conversation
- **WHEN** 用户在长对话底部点击历史
- **THEN** 无需向上滚动即可看到历史、新对话和切换入口，返回后仍在原阅读位置

### Requirement: Browse conversations across local trips
系统 SHALL 按原行程展示本机已保存的对话和草稿，保留各对话的操作上下文。
#### Scenario: Open a new trip and revisit an older conversation
- **WHEN** 用户切换或创建行程后打开历史
- **THEN** 可以按行程名称和日期辨认之前的对话，查看原文，选择回到原行程后继续，草稿与后续操作归属正确
#### Scenario: The original itinerary was removed
- **WHEN** 用户打开仍保存的对话，原行程已移除
- **THEN** 可从历史阅读记录；所有行程均移除后首页仍提供历史入口
#### Scenario: Shared snapshot
- **WHEN** 旅客在只读分享中打开助手
- **THEN** 历史仅显示该快照所属的对话

### Requirement: Resize the travel assistant
桌面助手 SHALL 支持通过左边缘和键盘调整、记住宽度，并适配窗口变化。
#### Scenario: Resize while reading
- **WHEN** 用户拖动边缘或用方向键调整后刷新
- **THEN** 面板宽度在视口容许的范围内恢复，输入草稿得到保留，窄屏使用全宽面板
