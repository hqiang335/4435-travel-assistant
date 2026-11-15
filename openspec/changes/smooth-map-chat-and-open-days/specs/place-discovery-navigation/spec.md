## ADDED Requirements
### Requirement: Continuous map exploration
系统 SHALL 在点击地图标签时保留当前缩放和中心，立即显示已有资料或加载反馈，异步补全仅更新当前选点。
#### Scenario: Nearby labels
- **WHEN** 用户放大景区连续点击两个小地点
- **THEN** 镜头不改变，最新选点卡立即可见，慢响应不得覆盖新卡或在关闭后重新打开
