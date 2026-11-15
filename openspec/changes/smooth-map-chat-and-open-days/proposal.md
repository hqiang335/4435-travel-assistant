# Proposal
## Why
2026-11-15 用户实测发现历史入口不可见、地图选点改变视野、卡片等待接口和默认结束时间阻止加点。依据用户六张截图与当前 Sites v18；对应 [E03](https://app.notion.com/p/4179b3ed3a15818b9cc8e5014acd258b) 地图、会话及行程交互。
## What Changes
- 历史列表独立显示，返回对话保留阅读位置与草稿。
- 地图标签选择保留镜头，即时展示缓存或加载卡，后补资料并防止旧请求覆盖。
- 新建行程默认结束时间为空；设置入口允许逐日指定或清除结束时间，客户端与规划器一致校验。
- 真实浏览器验收后更新同一 Sites 网址。
## Capabilities
### New Capabilities
无。
### Modified Capabilities
- `assistant-conversation-memory`: 历史列表即时可见。
- `place-discovery-navigation`: 保留地图视野和即时详情反馈。
- `trip-entry`: 每日结束时间可选并可后续编辑。
## Impact
浏览器地图、聊天、地点请求、行程结构与排程、服务端规划器、缓存版本。保留既有数值结束时间和所有存档。
