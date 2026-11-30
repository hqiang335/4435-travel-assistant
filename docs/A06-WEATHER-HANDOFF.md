# A06：行程小时天气

2026-11-13，分支 `codex/a06-hourly-weather`，承接已验收的 A04 / A05。当前先发布固定网址供用户验收，不修改 PR #44，也未创建天气 PR。

## 用户确认的范围

- 今日日期旁和地图左上角只放一个天气图标方框，点击展开独立天气面板；状态、来源和刷新均放在面板里。
- 查询所选行程城市及日期，按当天真实地点涉及的区组织；跨区可切换，不展示无关行政区。默认选当前地点所属区，没有安排时用城市参考。
- 可按需选具体地点；服务端通过高德 POI ID 再次核对城市与位置，GCJ-02 转 WGS-84 后按和风接口的两位小数精度查询。区域 / 城市中心使用和风 GeoAPI，均标注参考位置，不把预报当作场馆关闭证据。
- 展开后仅显示活动时间覆盖的小时（向相邻整点取整，不插值）；无安排或时间待定时，主动点击“查看可用小时”才展开其他可用小时。
- 可切换行程各日。过去、超过实际预报范围、只覆盖部分小时、缺项都明确表达；0% 与未知区分。小时预报不提供历史查询。
- 查询中可取消、失败或取消后可重试；刷新失败保留同一日期与位置的旧数据并标注，切换选择后迟到响应不会覆盖新选择。收起只隐藏面板，不等于取消查询。
- 验收修订：小时卡显示 `14:00–15:00`（末小时 `23:00–24:00`），表示用于行程展示的小时格；供应商原始字段仍是逐小时时点预报，不承诺整小时天气不变。
- 小图标按所选区域 / 地点的活动重叠分钟数概括，先合并重叠活动，重复到访同一 POI 合并计算。优先显示活动时段内有明确天气现象代码的雨雪，否则使用主要天气；仅有降水概率不会改成雨。展开后显示主要天气及雨雪时段。缺小时 / 未知现象时提示概览不完整；无已知雨雪时图标保持中性，无定时活动也不冒充全天预报。

## 服务端与工具契约

`GET /api/weather?city=广州&date=2026-11-14&district=南沙区`

可用 `place_id=<AMap POI ID>` 替代区域；不接受客户端指定上游 Host、密钥或未经核验的地点坐标。`refresh=1` 强制刷新天气，区域定位仍可读短期缓存。

`get_weather({city,date,district?,place_id?}, env)` 与浏览器使用同一处理函数。返回 `ok/status/query/location/hours/coverage/date_coverage/fetched_at/issued_at/missing_fields/source/cached/expires_at`。`status` 为 `ok`、`partial` 或 `out_of_range`；错误另有 HTTP 状态、code 和 message。字段缺失为 null，不用 0 填充。

`hours[]`：`time`（ISO UTC，界面按 Asia/Shanghai 展示）、`text`、`code`、`temperature_c`、`precipitation_mm`、`probability`（0–1）。`coverage` 是供应商返回的全部预报范围，`date_coverage` 是本次日期的可用范围；范围内仍只使用实际返回的小时。当前真实新接口没有发布时间，`issued_at` 为 null，界面提供实际获取时间，不能将 forecastTime 或 tag 当作发布时间。

QWeather JWT 使用 Web Crypto Ed25519，短期令牌在服务端生成。配置名：`QWEATHER_API_HOST`、`QWEATHER_DEVELOPER_ID`、`QWEATHER_PROJECT_ID`、`QWEATHER_CREDENTIAL_ID`、`QWEATHER_PRIVATE_KEY`。私钥在本机用户私密目录及被 Git 忽略的 `.env.local` 中，生产环境五项均为 Sites secrets；没有进入前端、分享载荷或仓库示例。私钥环境变量可用真实换行或转义的 \n。

小时预报取最多 240 小时，同一参考位置可跨日期复用 30 分钟进程内缓存；客户端按位置 / 日期缓存，手动刷新可跳过天气缓存。缓存不写行程与分享链接，不将查询产生的财务费用写入用户实付。单进程限流并非全局配额上限。

## 验证

- 119 项 Node 单元 / 模拟接口测试、TypeScript 检查和正式构建通过。天气接口 12 项覆盖 JWT 签名、跨日期缓存、时间覆盖、缺项、区域回退、POI 城市核验与坐标转换、错误与限流、取消和迟到响应、旧数据保留及活动小时筛选。概览另外 12 项覆盖明确跨度、分钟权重、短时雨雪、不相关雨、重叠与重复数据、雨雪区间、概率与现象区分、缺失中性图标、重复到访及 HTML 一致性。
- 受控异步测试验证：已有数据 → 查询中取消 → 重试成功 → 原取消请求迟到，仍保留重试结果，且不清空行程；不是依赖真实接口碰巧变慢来验收。
- 真实和风凭据验证：南沙 GeoAPI 返回广州市下的南沙位置；新小时接口实际返回 240 个小时与来源声明，未提供发布时间。
- 本地浏览器 390 × 844：创建 11/14–11/27 广州测试行程，加入香港科技大学（广州）14:20–16:20 与广州塔19:00–20:00。南沙显示 14/15/16 点，海珠显示19点；两区及两个地点都可选择，远期日期不编造数据。取消保留旧数据、重试与地图入口均已检查，控制台无错误。
- 线上 API：南沙、海珠与香港科技大学（广州）均 HTTP 200，返回真实数据；11/27 为 out_of_range / 空小时。检查响应不包含 Host、ID、令牌或私钥。
- 发现并修复地图顶层 pointer-events:none 继承导致天气图标无法点击的问题，天气入口显式恢复 pointer-events:auto。

## 发布与边界

固定网址仍为 https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site 。新版本复用原新站点及其公共受众，旧站点未改动。当前线上为第 5 版（小时跨度与活动时段概览），保存版本 `appgprj_6af6aedc4b94819186e2fca30c81c3d5~appgver_88ab9d28ddc48191ab7093ae53904644`，部署 `appgdep_6af71adfab408191a25e8c2849836d4e`，发布源码 `b776f2615860dcf1b450ceb90f17ddd281c2353b`，环境修订 2。已在固定网址点开天气，显示南沙区三个明确小时跨度及“活动时段以多云为主”；[本轮线上截图](verification/a06-weather/summary-panel.png)。旧版截图保留为历史。

11/13 的高德每日天气降级、是否调整 / 允许替换哪些点、AI 候选与差异页仍未实现。本次只查询和展示小时预报，不自动修改行程。原 iPhone 地点详情弹窗高度问题仍交由 B；新天气面板独立且显式约束高度，尚未进行真正 iPhone 硬件验收。

官方文档：[小时预报](https://dev.qweather.com/docs/api/weather/weather-hourly-forecast/)、[GeoAPI](https://dev.qweather.com/docs/api/geoapi/city-lookup/)、[JWT](https://dev.qweather.com/docs/configuration/authentication/)。坐标转换源于 MIT 许可的 [coordtransform](https://github.com/wandergis/coordtransform)，相关许可已保留在源码中。
