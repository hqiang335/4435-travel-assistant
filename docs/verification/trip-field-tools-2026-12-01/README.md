# 慢行 · 地图与随行工具版

2026 年 12 月 1 日，本地 4176 接入 jchen 交接分支 `codex/workbench-v15-handoff@d53ee22` 的地图行程栏、逐小时天气、费用账本和附近推荐。融合前的「慢行 · 行程卡联合编辑版」保存在本地标签 `manxing-agent-joint-edits-2026-11-30`，提交 `e830a3a`。本轮验收版本的本地标签为 `manxing-trip-field-tools-2026-12-01`。

## 高德真实查询

使用 4176 原有的服务端配置，从成都杜甫草堂博物馆的公开地点测试。北京时间 00:06:19，地点详情返回 `10000 / OK`。00:07 的逆地理编码、附近搜索和步行路线也均返回 `10000`。查到陈麻婆豆腐旗舰店，参考人均 71 元，从所选起点步行约 11 分钟。浏览器打开高德用量页时跳转到登录平台，本次可确认接口恢复，账户剩余次数待登录查看。[接口实测记录](amap-live.json) · [高德用量详情](https://console.amap.com/dev/flow/manage)

00:14，在独立的浏览器测试行程中，三个成都景点、两个驾车路段均加载成功。选中熊猫基地时，左侧显示第二站和预计游览时间 10:37–11:37。[真实地图截图](desktop-map-live.png) · [浏览器接口与选中状态](map-browser-live.json)

## 本地验收

| 功能 | 核对结果 |
| --- | --- |
| 地图行程栏 | 桌面常驻，手机可收起、半展开或展开。点击标记名称可选中左栏对应站，选左栏可高亮标记。模拟地点和路线配额耗尽后，三站仍按已保存的顺序显示，可切日和打开详情。[桌面断额截图](desktop-map-quota.png) · [手机行程栏](mobile-map-itinerary.png) |
| 预算与账本 | 设置个人总预算 2,000 元、每餐人均上限 80 元后可刷新读回。两人分摊 38.01 元分别为 19.01 和 19.00 元。移动旅行日期后消费仍在原日，确认删除后刷新可读回，撤销可恢复。[费用页](desktop-budget.png) |
| GPS 与附近推荐 | Chrome 模拟设备定位后完成坐标转换。将起点从成都手动改到杭州，新结果使用杭州，旧卡仍指向成都。点名草堂附近时使用草堂坐标。精确起点和路线只保存在当前页面内存中，刷新可重新查路。真实手机的系统授权和 GPS 精度待测。[附近结果截图](desktop-nearby.png) |
| 逐小时天气 | 今日、地图和助手支持按日期和地点查看逐小时预报。受控回包覆盖预报时段和降水概率缺失。4176 的真实天气请求返回 `503 WEATHER_UNCONFIGURED`。和风项目的 API Host 和服务端签名凭据就绪后可核验真实天气。[小时天气回放](desktop-hourly-weather.png) · [缺少配置时的手机界面](mobile-weather-unconfigured.png) · [和风身份认证](https://dev.qweather.com/docs/configuration/authentication/) |

浏览器回归覆盖了 1440、1280、390、320 像素宽度。562 项自动化测试通过，构建、TypeScript 及 OpenSpec 严格校验通过。整库 ESLint 与融合前标签逐文件对比，均为原有的 86 个错误和 26 个警告。[浏览器检查记录](results.json) · [OpenSpec 变更](../../../openspec/changes/integrate-trip-field-tools/proposal.md) · [项目执行清单](https://app.notion.com/p/4179b3ed3a15814886b1d9070805ad13)
