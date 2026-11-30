# 慢行 · 旅行工作台 v15

已通过用户验收的地图与对话式旅行工作台，交给协作者继续整合。v15 是 A 站点的验收/部署编号，不是 npm 包版本或 Trip 数据版本。本 PR 不自动合并 main、不部署网站，也不包含其他开放 PR 的新增实现。

[在线体验 A 的 v15](https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site) · [完整交接与合并说明](docs/V15-HANDOFF.md) · [项目现状](docs/PROJECT_STATUS.md)

## 当前功能

- 自选城市、日期、人数，地图选点与真实地点/交通查询；固定酒店、预约、车站、最晚到达及缓冲。
- 对话查询地点、图片和路线，结合已保存偏好；模型选择工具，同一天多站联合调整，区分主动修改与后续时刻变化。
- 预览不保存；用户接受后原子保存，支持刷新读回与撤回。连续修订替代旧卡、取消使旧卡失效，5分钟核算有效期和主动重新核算。
- 假设下雨时委托挑选室内组合并预览，保护固定事项；整段改期保留天数和历史账目日期金额。
- 设备定位/手动选点、GCJ-02转换、蓝点精度和时间；保持缩放、拖图解除跟随、关闭停止更新、失败可恢复。
- 每次新找附近核对位置，按当前快照检索与核实路线；跨城市推荐不改原旅行，旧卡片/路线保持原快照。
- 和风小时天气、地点/区域时段概览；地点照片放大与返回、偏好编辑、本机实付记账分摊、隔离账目的只读/独立副本分享。

参考费用不计实付，也不以参考预算阻止保存。地点删除保留账目；费用删除和整份旅行删除有各自的确认/撤回边界。

## 拉取与运行

建议 Node.js 24 LTS。先完整拉取交接分支，避免只取最后一个定位补丁：

```sh
git clone --branch codex/workbench-v15-handoff https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
```

复制 `.env.example` 为 `.env.local` 并填写自己的配置。macOS/Linux 可用 `cp .env.example .env.local`；PowerShell 可用 `Copy-Item .env.example .env.local`。不要提交实际凭据。

标准开发入口：

```sh
npm run dev
```

打开终端打印的本机网址（默认5173）。跨平台兼容预览也支持同一套业务处理函数及定位转换接口：

```sh
node scripts/preview-local.mjs --port 4173
```

后端变更后重启兼容预览。设备定位使用 HTTPS 或 localhost；手机同Wi-Fi的普通 LAN HTTP 不能作为真实定位的可靠验收环境，真机建议直接访问 HTTPS 站点。手动选点可以独立使用。

| 能力 | 配置 |
| --- | --- |
| 地图、POI、路线、定位转换 | `AMAP_JS_KEY`、`AMAP_SECURITY_JS_CODE`、`AMAP_WEB_SERVICE_KEY` |
| 默认模型问答/改程 | `DEEPSEEK_API_KEY`；可选模型配置见 `.env.example` |
| 和风小时天气 | `QWEATHER_API_HOST`、开发者/项目/凭据ID及 `QWEATHER_PRIVATE_KEY` |
| 可选美团资料 | `MEITUAN_DEVELOPER_TOKEN` |
| 可选飞猪桥接 | `FLYAI_BRIDGE_URL`、`FLYAI_BRIDGE_TOKEN`，见[桥接说明](services/flyai-bridge/README.md) |

Key不可互换。除底图所需公开配置外，敏感凭据仅留服务端。缺配置须显示缺项，不表示这些服务可以免配置使用。A线上密钥不会随Git传给协作者。

## 验证

```sh
npm test
npx --no-install tsc --noEmit
npm run build
```

用户验收的v15基线为435项：433通过、2项需要额外FlyAI CLI依赖的既有可选检查跳过。本次交接新增兼容预览端点回归，最终干净副本计数及构建结果见[交接验证](docs/verification/v15-handoff.md)。这些工程检查不需要真实接口凭据。

真实模型/高德接口、浏览器、生产冒烟与模拟设备更新的边界分别记录在 [v15验收](docs/verification/conversation-local-adjustment/v15-verification.md)、[v14验收](docs/verification/conversation-local-adjustment/v14-verification.md)及[发布记录](docs/verification/conversation-local-adjustment/release.md)。历史截图/日志保留其原日期，不表示本次又重跑了全部真机测试。真实手机定位精度与走动效果尚未验收。

## 整合边界

- 当前为浏览器本机行程/会话存储，无账户云端同步或共同编辑；换网址的数据不自动迁移。
- 精确位置临时使用，不默认进入行程、账目或分享；普通聊天只发送位置可用性与不含坐标的版本信息。
- 不实现后台导航；实际导航交给高德。无实时票务库存、付款/下单，也不保证所有第三方事实和完整营业约束均已覆盖。
- 任意城市完整多日AI初始规划仍不等于已实现；已有行程局部调整才是本次验收重点。
- [PR47](https://github.com/hqiang335/4435-travel-assistant/pull/47)、[PR48](https://github.com/hqiang335/4435-travel-assistant/pull/48)检索质量，以及[PR49](https://github.com/hqiang335/4435-travel-assistant/pull/49)拖动/改期是其他分支，需按[合并说明](docs/V15-HANDOFF.md)逐项整合。

`.openai/hosting.json` 保持目标main的绑定，不把A站点ID覆盖给接收方；各站点独立配置、独立发布。GitHub push/merge不会自动发布A或B站点。

历史资料：[11月15日交付](docs/RELEASE-2026-11-15.md)、[11月18日整合](docs/INTEGRATED-WORKBENCH-HANDOFF.md)、[OpenSpec](openspec/README.md)、[开发约定](AGENTS.md)、[协作流程](docs/planning/COLLABORATION.md)。旧说明中的版本/未完成项只代表当时状态，以本页和v15交接为准。
