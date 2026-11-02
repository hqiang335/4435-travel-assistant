# 旅游 Agent：API 字段、接入与授权核验

核验日期：2026-10-21（Asia/Shanghai）。用途：课程项目中期工作材料。

**证据边界：已核实官方公开文档，并由根代理使用现有高德 MCP 连接器完成成都的有限真实查询。没有使用团队自有 REST Key 集成 APP，没有完成计费账号、票务生产审批或城市覆盖率验证。** 下表“可返回”指文档定义了该字段，不能推导为每一个地点、日期或账号必定有值。当前未申请任何新账号、未充值、未创建订单。本文件不包含凭据。

机器可检查目录：[api_catalog.csv](api_catalog.csv)，26 条记录、12 列，UTF-8 标准 CSV；没有公式或隐含计算。URL 留空表示尚未选择具体场馆、没有统一公共入口，不使用无关网址充当来源。验证级别分为 **D：官方文档定义**、**M：现有 MCP 连接器单次/少量真实查询**、**I：团队自有凭据与 APP 集成**、**F：现场/跨日期覆盖验证**。本轮有 D 和部分 M，尚无 I/F；M 不是 I 的替代。

### 0.1 本轮 MCP 真实查询证据

以下来自根代理于 2026-10-21 19:11:30（UTC+08:00）记录的 [api_probe_summary.json](api_probe_summary.json)。是现有高德 MCP 适配结果，可能归一化或省略原始 REST 字段，不能用“本次未见”证明供应商所有 REST 接口都不提供。

| 查询 | 本次真实返回 | 可以报告 | 尚不能报告 |
|---|---|---|---|
| 成都博物馆 `B001C8SBG2`、成都杜甫草堂博物馆 `B001C06EMZ` 详情 | 坐标、评分均为 4.8、照片、营业时间；成都博物馆 `opentime2` 有长季节描述而 `open_time` 为空；杜甫草堂 08:30–19:00、18:00 停售票；消费字段未获可用值 | MCP 能取得这两个地点的部分基础/商业数据；同一语义可能落在不同字段 | 全城覆盖率、实时票价/库存、评论正文、团队 REST 已接好 |
| 成都博物馆→杜甫草堂公交 | 5 个方案；第一返回方案 2703 秒、步行 1565 米；线路名包含方向；入站仅泛称“出入口”；末段下车 `C1口`；没有可用车费 | 真实样本已有换乘、方向、末段出口和步行步骤；字段存在不完整情况 | 第一方案是最佳推荐、入口号完整、各时刻路线一致、实际现场仍相符、实时车辆延误 |
| 成都天气 | 返回 2026-10-21 至 2026-10-24 共 4 天 | 该连接器本次返回 4 天，而非机械按文档文字假设固定 3 天 | 分钟雨势、逐小时降水、官方预警或团队自有天气集成 |

MCP 的公交工具参数未提供计划出发时刻，本次没有检验任意未来出发时刻行为。上表第一方案只是返回顺序，**未作推荐、未执行实际旅行**。详细 JSON 已将 `cost`/`fare` 等缺失值归一化为 null。

## 1. 项目接入结论

内地单城市课程 MVP 的候选主线为：**一个内地地图体系的底图 + POI + 公交/步行路径，和风天气负责细粒度天气，人工核验景点的票务与开放规则，购票通过官方/合作平台外链完成**。高德可优先测试，百度作为对照；依据本城出口、方向、步行分段的覆盖率选定主供应商。不能将供应商 App 上可见的全部功能当作开放 API 权益。

Google Places 有少量评论文本与国际地点数据，但普通 Places/Routes 存在混图、缓存和归属限制，且 Cloud Billing 的地区与付款条件需要实际核实。因此**不把 Google Places 的评分、评论和坐标直接合并到高德地图卡片作为默认架构**。可以采用独立 Google 模式或外链；Google Places UI Kit 有单独的非 Google 地图例外，须按其自身产品、地域与许可评估。依据见第 5 节。

项目功能承诺应区分：① 地点与评分；② 小样本评论展示；③ 票务外链；④ 实时价格/库存查询；⑤ 创建/取消订单。后四者并不包含在普通地图地点详情中。

## 2. 功能 × 供应商 × 字段 × 缺口 × 申请

| 项目功能 | 供应商/接口 | 文档对应的具体数据 | 已知上限/条件与缺口 | 申请路径/项目处理 |
|---|---|---|---|---|
| 地点搜索、附近景点/餐馆/酒店 | 高德 POI v3 `/v3/place/text`、`around`、`detail` | `id,name,location,type,typecode,address,tel`；`extensions=all` 可有 `biz_ext.rating,cost`、照片、室内、入口 `entr_location` | `exit_location` 虽列在表中，官方明确“目前不会返回内容”；不可承诺 POI 出口。评分/人均只针对部分行业；人均不是日期房价/门票价；无完整评论正文。旧订票/订房字段逐渐废弃 | [高德 v3 文档](https://lbs.amap.com/api/webservice/guide/api/search/)；[创建 Web 服务 Key](https://lbs.amap.com/api/webservice/guide/create-project/get-key)。个人账号先测 v3 权限 |
| 更丰富地点字段 | 高德 POI 2.0 `/v5/place/text`、`around`、`detail` | 基础字段；通过 `show_fields` 请求 `business`、`photos`、`navi`、`children`；商业字段可有营业时间、评分、人均消费；导航可有 `entr_location,exit_location` | **当前官方页仍标明“面向企业开发者试用阶段”**；不能假定个人 Key 可用。ID 查询最多 10 个 ID；分页 `page_size` 1–25，`page_num` 1–100；不同搜索方法返回字段可能不同 | [POI 2.0](https://lbs.amap.com/api/webservice/guide/api/newpoisearch)。申请工单确认资格/配额后再选 v5 |
| 地铁/公交、步行详情 | 高德 v5 `/v5/direction/transit/integrated`，v3 细分结构 | `transits,segments`；`walking.steps`、`bus.buslines`；站点、线路、途经站、出入口；`show_fields=cost` 可有总耗时与费用，`polyline` 返回折线 | v5 文档将细分结构引用 v3；`date,time` 为出发时间筛选，**不是实时公交车辆定位/到站流**；含等车的预计时长也不是实时到站承诺。出口可能缺失 | [v5](https://lbs.amap.com/api/webservice/guide/api/newroute)、[v3](https://lbs.amap.com/api/webservice/guide/api/direction)。同一地图体系内使用，先抽样验证 |
| 驾车拥堵与预计用时 | 高德 v5 driving | `distance`、`cost.duration`；可请求 `tmcs` 分段拥堵、`polyline`，可选避拥堵策略 | 仅可据对应出行模式使用；不能用驾车矩阵代替公交矩阵。道路拥堵不等于景区排队时长 | 同一 [路径规划文档](https://lbs.amap.com/api/webservice/guide/api/newroute) |
| 地点补充 | 百度地点检索 v3 `/place/v3/search`、`detail` | `uid,name,location,address,telephone`；`detail_info.shop_hours,price,overall_rating,comment_num,detail_url,navi_location` 等 | `comment_num` 是数量，**并非评论文本**；`price` 是商户价格字段，不等于房型/门票库存报价。照片及营业状态等能力可能须商用授权、额外开通；单页最多 20 POI | [百度地点 v3](https://lbsyun.baidu.com/docs/webapi?title=placev3/guide/webservice-placeapiV3/interfaceDocumentV3)、[申请 AK](https://lbsyun.baidu.com/apiconsole/key)。作为独立百度适配器验证 |
| 方向、站数、出口说明 | 百度轻量公交 `/directionlite/v1/transit` | `routes.duration,price,line_price`；`steps.instructions,type,path`；`vehicle.name,direction_text,start_name,end_name,stop_num,start_time,end_time`；文档注明 `end_name` 包含出口信息 | 请求 `steps_info=1`；同城接口，默认输入/输出 BD-09；不是保证每站有出口，也不是车辆实时 ETA。本文所核接口参数表未定义任意未来出发时间筛选 | [百度轻量公交](https://lbsyun.baidu.com/docs/webapi?title=directionlite/guide/webservice-lwrouteplanapi/transit)。与高德做同 OD 对照 |
| 国际地点搜索 | Google Places API (New) Text/Nearby Search | `id,displayName,formattedAddress,location,types,primaryType,businessStatus,googleMapsUri` 等，按 FieldMask 返回 | Text Search 全部分页最多 60 条，单页最多 20；Nearby 单次 1–20 条（默认 20），不是全量下载。名称 `displayName` 与资源名 `name` 不同 | [Text Search](https://developers.google.com/maps/documentation/places/web-service/text-search)、[Nearby](https://developers.google.com/maps/documentation/places/web-service/nearby-search)、[控制台](https://console.cloud.google.com/google/maps-apis/overview)；需 Billing |
| 开放时间、评分、价格范围 | Google Place Details (New) | `regularOpeningHours,currentOpeningHours,rating,userRatingCount,priceLevel,priceRange,websiteUri` | 这些字段属于较高 SKU；价格级别/范围并非某天可预订的报价；`reservable` 是属性，并非已获得预订 API | [字段与 SKU](https://developers.google.com/maps/documentation/places/web-service/data-fields)；[Place Details](https://developers.google.com/maps/documentation/places/web-service/place-details) |
| 评论文本与照片 | Google Place Details (New) | `reviews[]` 中 `text,originalText,rating,publishTime,relativePublishTimeDescription,authorAttribution,googleMapsUri`；`photos[]` 为照片资源引用 | **最多 5 条评论，按相关性排序；最多 10 张照片引用**；没有全部评论分页。New 的评论不能套用 Legacy `reviews_sort=newest`。图片媒体另调 Photo、单独计费 | [Place/Review 资源](https://developers.google.com/maps/documentation/places/web-service/reference/rest/v1/places)。需作者与 Google Maps 归属，见第 5 节 |
| 国际多模式交通路线 | Google Routes `computeRoutes` | `routes.duration,distanceMeters,polyline`；`legs.steps.navigationInstruction,travelMode,transitDetails`；公交方向 `headsign`、线路、上下车站、时间、站数 | `TRANSIT` 不支持中间途经点；不能直接一次请求优化多景点公交顺序；最多主路线加 3 条备选；票价只在所有步骤票价均可确定时返回。没有通用地铁出口号保证 | [公交路线](https://developers.google.com/maps/documentation/routes/transit-route)、[REST 字段](https://developers.google.com/maps/documentation/routes/reference/rest/v2/TopLevel/computeRoutes) |
| 出行时间矩阵 | Google Routes `computeRouteMatrix` | 每个 OD 的 `originIndex,destinationIndex,duration,distanceMeters,status,condition` | 按 **element=起点数×终点数** 计费；一般非公交最多 625 elements；公交或 `TRAFFIC_AWARE_OPTIMAL` 最多 100。矩阵没有逐步导航细节 | [矩阵文档](https://developers.google.com/maps/documentation/routes/compute_route_matrix) |
| 地图载体 | 高德 JS API/原生 SDK；Google Maps JavaScript/Maps SDK | 底图、覆盖物、标记、折线、地图交互 | 地图组件不自动附送 Places/路线/票务数据；不同服务独立申请/计费。地图归属不能遮挡。坐标必须带体系标签 | [高德 JS](https://lbs.amap.com/api/javascript-api-v2/summary)、[Google 平台](https://developers.google.com/maps/faq) |
| 城市天气基础版 | 高德 `/v3/weather/weatherInfo` | `lives.weather,temperature,winddirection,windpower,humidity,reporttime`；`forecasts.casts` 每日昼夜天气/温度/风 | 按 adcode 行政区查询；页面描述当天及后续日预报，实际长度要检查。**没有逐小时降水概率、分钟雨势或官方预警的同等字段** | [高德天气](https://lbs.amap.com/api/webservice/guide/api/weatherinfo)。适合基础降级 |
| 逐小时降水、预警 | 和风天气 | 小时：`hours[].forecastTime,condition,temperature,precipitation.amount/intensity/probability,wind,visibility`；每日、分钟降水、官方预警另有接口 | 当前新文档小时预报最多 240h、每日最多 10 天；分钟降水中国地区未来 2h；预警覆盖按地区。预报是概率/预测，不能宣称确定下雨或自动保证安全 | [小时](https://dev.qweather.com/docs/api/weather/weather-hourly-forecast/)、[每日](https://dev.qweather.com/docs/api/weather/weather-daily-forecast/)、[分钟](https://dev.qweather.com/docs/api/minutely/)、[预警](https://dev.qweather.com/docs/api/warning/) |
| 门票商品与外链 | Viator Affiliate API Basic；人工官方票务入口 | 商品标题、说明、图片、评分/评论数、起价、可用日历及跳转链接，具体端点权限取决于 access tier | Basic 交易在 viator.com；“起价/日历”不是已经校验指定人数日期的最终可售库存。内地单城商品覆盖须实测 | [接入层级](https://partnerresources.viator.com/travel-commerce/levels-of-access/)、[Basic 流程](https://partnerresources.viator.com/travel-commerce/affiliate/basic-access/golden-path/) |
| 门票实时库存、产品评论、下单 | Viator Full / Full + Booking | Full 增加实时可用性与产品评论；Full + Booking 增加交易/取消等 | 须申请升级和 certification；评论端点不是 Basic 权限；票务产品评论不是城市所有景点 UGC 库 | [技术指南](https://partnerresources.viator.com/travel-commerce/technical-guide/)、[接入流程](https://partnerresources.viator.com/travel-commerce/implementation/) |
| 酒店供给与可订价 | Booking.com Demand / Expedia Rapid | 住宿内容、日期/人数搜索与报价、可用性；重定向与站内预订能力取决于合同/接入产品 | **伙伴 API，不是任意学生账号立即开通**；Booking Demand 先成为 Managed Affiliate、签合同取得 Partner Centre 和 affiliate ID；Expedia 先申请合作伙伴 | [Booking 前置条件](https://developers.booking.com/demand/docs/getting-started/prerequisites)、[Expedia 接入](https://developers.expediagroup.com/docs/products/rapid/setup/getting-started) |
| 航班搜索/确认/预订 | Amadeus Self-Service | Flight Offers Search → Flight Offers Price → Flight Create Orders；接口分别处理搜索、重新验价、订单 | 测试与生产不同；航班实际出票需 consolidator 合同，生产市场有资格限制；售后须依合作方。不能把“创建 PNR/订单”等同已出票 | [Amadeus 官方 FAQ](https://admin.developers.amadeus.com/self-service/apis-docs/guides/developer-guides/faq/) |
| 内地火车票、国内票务生态 | 铁路 12306 官方外链/手动录入；飞猪合作接口 | 用户录入车次、到离时间作为规划硬约束；有资格的飞猪供应商可接订单/出票回调 | 未核实到面向学生、可自由调用的 12306 官方售票 API。飞猪火车票是定向开放，企业身份、运营邀请，不是公共余票接口 | [12306 官方说明](https://mobile.12306.cn/mormhweb/zxdt/202412/t20241211_43192.html)、[飞猪 TOP 接入](https://open.alitrip.com/docs/doc.htm?articleId=104093&docType=1&source=search&treeId=113) |

### 2.1 交通卡片应保留的事实字段

应用内部建议分开保存 `provider,provider_place_id,coordinate_system,fetched_at,travel_mode,departure_time,arrival_time,duration_seconds,fare,currency,route_polyline,legs,source_url`。公交 leg 再包括线路名/方向、上下车站、站数、出入口、前后步行步骤、数据是否缺失。这是本项目的数据契约建议，不是声称所有供应商使用相同字段名。

方向、出口、步行说明由 API 原文/模板呈现；LLM 只能解释已验证的字段。缺字段时展示“出口信息暂不可用”和导航入口。切勿让模型猜 A/B/C 出口。高德为 `经度,纬度`；百度轻量公交输入为 `纬度,经度`，即使统一坐标系也要防止序列写反。[百度参数定义](https://lbsyun.baidu.com/docs/webapi?title=directionlite/guide/webservice-lwrouteplanapi/transit)

## 3. 申请、资格、Billing 与当前收费快照

### 3.1 高德

申请流程：注册/实名认证 → 控制台创建应用 → 服务端建 **Web 服务** Key → 前端另建 **Web 端 JS API** 或原生 SDK 对应 Key → 按实际用途确认许可和权限。不是把同一个服务端 Key 暴露给浏览器。[官方 Key 指南](https://lbs.amap.com/api/webservice/guide/create-project/get-key)

2026-10-21 公开定价页快照：个人认证、非商业目的的免费月额度，**仅自注册认证之日起 1 年**；基础 LBS 150,000 次/月，基础搜索 5,000 次/月，地图定位 1,500,000 次/月，天气 5,000 次/月。类别在多个平台共享额度，不是每个接口各得一份。页面基础标价：LBS/搜索/天气 **30 元/万次**；基础地图定位 **3 元/万次**。新策略注明自 2025-05-20 陆续执行。账号最终权益、QPS、续期和许可费仍看控制台。[公开定价与月配额](https://lbs.amap.com/upgrade)

自然人研究学习可有基础免费额度；学校/组织运营、公开商业使用、为第三方开发等不能简单沿用个人学习条件。是否需要技术服务许可按实际主体/用途办理，不能只看是否收费。POI v5 另有企业试用门槛。[高德协议](https://lbs.amap.com/pages/terms/)、[许可 FAQ](https://lbs.amap.com/faq/advisory/authorization/43168)

### 3.2 百度

入口：[百度开发者平台](https://lbsyun.baidu.com/)、[AK 控制台](https://lbsyun.baidu.com/apiconsole/key)。个人/企业按身份认证；服务端 AK 配置 IP/SN 等校验，客户端使用对应产品类型。个人试验权益与商用授权是不同层次。

2026-10-21 公开权益表：个人 Web 地点检索 **100 次/日、3 QPS**；路线规划及轻量驾车/步行示例 **5,000 次/日、3 QPS**。公交轻量具体归类与账号权益须在控制台确认，不能从相邻行擅自推导。企业试用/授权权益不同。[开发者权益表](https://lbsyun.baidu.com/solutions/privilege)

当前配额包页面标示基础服务/搜索包 **300 元/12 万次**，有效期 372 天；并注明仅购买技术服务授权的企业认证开发者可在线购买相关流量包。授权费、QPS 包与调用包应分开预算；这些价格不等于学生可直接充值后解锁全部数据。[官方配额包](https://lbsyun.baidu.com/cashier/quota?from=privilege)

### 3.3 Google Maps Platform

申请入口：[Google Cloud Maps 控制台](https://console.cloud.google.com/google/maps-apis/overview)。创建 Cloud project → 建立/关联有效 Cloud Billing → 启用所需 API → 创建并限制 Key。个人开发不需先成为 OTA 合作商，但有效付款资料、所在地区与服务权限仍是前提。[Places 使用与计费](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing)

Google Cloud 官方建 Billing 指南明确提示部分服务在中国等地区有访问限制；国家决定币种/支付方式，不能随意切换。支持卡种取决于国家与产品，一般信用卡/借记卡；不能保证内地银行卡成功，也不应填写虚假账单地区。企业可另问学校或合规转销商。没有验证该团队账号可注册/支付。[建立 Billing](https://docs.cloud.google.com/billing/docs/how-to/create-billing-account)、[付款方式](https://docs.cloud.google.com/billing/docs/how-to/payment-methods)

下表为 **2026-10-21 核实、官方页面最后更新 2026-10-20 UTC** 的全球美元价。免费量按 SKU/月；价格为超免费量后首档每 1,000 events，非印度价，税另看账单。**不是所有 API 一律每月 200 美元免费**。[官方价表](https://developers.google.com/maps/billing-and-pricing/pricing)

| SKU | 每月免费 events | 首档 USD / 1,000 events |
|---|---:|---:|
| Dynamic Maps（JS） | 10,000 | 7 |
| Maps SDK（基础） | unlimited | 0（其他服务另计） |
| Place Details Essentials | 10,000 | 5 |
| Place Details Pro | 5,000 | 17 |
| Place Details Enterprise | 1,000 | 20 |
| Place Details Enterprise + Atmosphere（评论等） | 1,000 | 25 |
| Text/Nearby Search Pro | 各 5,000 | 各 32 |
| Place Details Photos | 1,000 | 7 |
| Compute Routes Essentials | 10,000 | 5 |
| Compute Route Matrix Essentials | 10,000 elements | 5 / 1,000 elements |

费用按请求字段触发的最高 SKU。地点搜索拿名称与位置、详情拿评分与营业时间、详情拿评论、照片媒体请求会产生不同调用；FieldMask 不用 `*`。高阶路线特性也可能升级 SKU。应设 API 配额限制；Billing 预算提醒本身不是自动硬停费开关。[Places 计费](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing)、[成本控制](https://developers.google.com/maps/billing-and-pricing/manage-costs)

### 3.4 和风天气

入口：[开发者开始](https://dev.qweather.com/docs/start/)、[控制台](https://console.qweather.com/)、[项目与凭据](https://dev.qweather.com/docs/configuration/project-and-key/)。创建项目、专属 API Host 和 JWT 凭据；JWT 为推荐方式。当前新天气文档为 `/weather/v1/hourly/{latitude}/{longitude}` 等，不能盲抄旧文章中的 v7/host/字段。是否存在旧接口兼容要用账号文档/响应验证。

2026-10-21 价表：天气与基础服务价格组每月合计前 **50,000 请求免费**，接下来 950,000 请求 **¥0.0007/次**，之后阶梯下降；不是每个天气 endpoint 各免费 50,000。自然月结算、小时应计，最小计费 ¥0.01。[和风定价](https://dev.qweather.com/docs/finance/pricing/)

中国用户官方支持支付宝（绑定信用卡、储蓄卡、余额等）；企业可按规定银行转账。无需把海外信用卡当作必要条件。实际认证、可用额度、接口权限待本团队控制台确认。[支付说明](https://dev.qweather.com/docs/finance/billing-and-payment/)

## 4. 票务、酒店、交通预订与评论的数据分层

| 数据/动作 | 课程 MVP 做法 | 进阶可接入方式 | 不应混淆的内容 |
|---|---|---|---|
| 景区名称、地址、营业时间、地图评分 | 内地地图 API + 官方网站人工核对 | 供应商内容合同 | 评分不能替代原始评论；营业时间不能证明当天有票 |
| 门票官方入口、预约要求、学生票证件规则 | 保存官方 URL、人工核验日期/来源；让用户跳转完成 | 景区/博物馆自身合作接口；经审批 OTA API | 链接不是实时库存 API；“学生票”常有年龄/学籍/节假日例外 |
| 门票起价、产品简介、供应商评分 | Viator Basic 或其他经过授权的联盟 feed | 申请 Full 获实时可用性；Full + Booking 站内交易 | 起价不是结算价格；有可用日历不代表已对日期/人数验库存 |
| 酒店地图列表、人均/价格级别 | 高德/百度地点信息；用户填已订酒店 | Booking Demand / Expedia Rapid 签约合作 | 地图酒店字段不是房型、取消政策、税费、可订库存 |
| 航班查询与到达时间 | 用户填已买机票/航班行程作为边界 | Amadeus 搜索/验价；生产出票须 consolidator | 搜索 offer、验价、订单、实际出票为不同状态 |
| 内地火车票 | 官方 12306 跳转；用户录入已订车次/时间 | 有资质平台商务合作；按合同而非抓网页私有接口 | 公开网页的内部 endpoint 不是向第三方提供的公共售票 API |
| 景点/餐馆评论文本 | 用户自写反馈；明确来源的授权小样本 | Google 至多 5 条相关评论；Viator Full 的产品评论 | 点评/小红书/携程在自有 App 可见的 UGC 不代表第三方获得批量 API 权利 |

Viator：注册 affiliate 后官方称可获得 Basic 自助权限；Full/Full+Booking 要审批和认证，不保证课程团队立即通过。官方说明 signup/API access 无额外费用，但交易、佣金和付款能力依协议；不把佣金率写成固定保证。Full 的 `/reviews/product` 可返回单产品评论（单次最多 500），要求正确评分、来源归属、不可被搜索引擎索引，不能只选最高分展示。[层级](https://partnerresources.viator.com/travel-commerce/levels-of-access/)、[费用/资格](https://partnerresources.viator.com/travel-commerce/affiliate/)、[评论技术规则](https://partnerresources.viator.com/travel-commerce/technical-guide/)

Booking：Demand API 必须先是 Managed Affiliate Partner，并签约获得 Partner Centre、API token 与 affiliate ID；有 Sandbox，但也需要凭据。Expedia Rapid 也先申请 partner，再测试、满足上线要求。公开资料不足以给该学生项目确定审批时长、费用或生产额度。[Booking 前提](https://developers.booking.com/demand/docs/getting-started/prerequisites)、[Booking Sandbox 示例](https://developers.booking.com/demand/docs/getting-started/try-out-the-api)、[Expedia 接入](https://developers.expediagroup.com/docs/products/rapid/setup/getting-started)

Amadeus：Self-Service 可测试并有按产品划分的免费额度；本轮未逐 API 确认当前额度，因此不列统一免费数。Flight Create Orders 生产需出票合作合同；售后和退款由 consolidator 协作处理。[官方 FAQ](https://admin.developers.amadeus.com/self-service/apis-docs/guides/developer-guides/faq/)

飞猪：官方存在景区门票码、火车票供应商等接口，但这是商家/系统商接入，门票码文档涉及回调、幂等和签名，并非面向消费者的任意景区可售库存搜索接口。火车票类目为定向开放，企业身份入驻且需要运营开放申请链接。[门票码文档](https://open.alitrip.com/docs/doc.htm?articleId=119320&docType=1&treeId=736)、[火车票定向开放](https://open.alitrip.com/docs/doc.htm?articleId=104093&docType=1&source=search&treeId=113)

携程：本轮访问 `open.ctrip.com` 被重定向到联盟 `u.ctrip.com/alliance/`，页面只可读到 loading，**未核实到学生可自助申请、包含明确字段/配额的消费端酒店/门票库存 API**。列为商务待确认，不以第三方聚合商广告代替官方接入承诺。[实际入口](https://open.ctrip.com/)

12306：本轮未找到面向个人开发者的官方公开售票 API；官方 2024-12 公告强调其官方渠道属性及未授权第三方发售/办理相关业务。不能把“未找到”扩大为所有铁路数据合作永不存在；本项目应使用官方外链与用户输入，不把反爬接口用于售票。[12306 官方公告](https://mobile.12306.cn/mormhweb/zxdt/202412/t20241211_43192.html)

## 5. 缓存、混图、归属与 LLM 使用边界

### 5.1 Google 的明确规则与例外

- 普通 Places API：可无对应地图展示，但**不能与非 Google 地图结合**。Routes 结果显示在地图上也须 Google Map；无地图展示仍有归属要求。不能把“评分卡在地图旁边”当然视作摆脱结合使用限制。[服务特定条款 §14/§19](https://cloud.google.com/maps-platform/terms/maps-service-terms)、[Routes 政策](https://developers.google.com/maps/documentation/routes/policies)
- **Places UI Kit 是明确例外**：服务特定条款 §15.1 允许其用于有/无地图，包括 non-Google map。这个例外不扩展为可以自由抽取普通 Places API 数据。若项目确需 Google 补充，单独验证 UI Kit 地域覆盖与界面限制。[同一条款 §15](https://cloud.google.com/maps-platform/terms/maps-service-terms)
- place ID 可长期存储；Places/Routes 经纬度有最多 30 天的明确临时缓存例外。不能推导为所有评分、评论、照片、折线、营业时间都可永久建库，或“所有字段均可缓存 30 天”。按接口与数据类型执行删除/更新策略。[服务特定条款](https://cloud.google.com/maps-platform/terms/maps-service-terms)
- 评论/照片须保留作者归属、来源访问入口；使用可用作者信息（头像、名称、profile link）并明确 Google Maps 来源。展示评论要说明排序/筛选方式；API 返回是相关性小样本，不应称“游客最新全部评价”。Google 还对自带 AI summaries 规定披露和原文展示要求。[Places 展示政策](https://developers.google.com/maps/documentation/places/web-service/policies)
- 不将 Google Maps 数据用于训练、测试、验证或微调 ML/AI 模型；不要把运行时 Agent 规划与“训练模型”混为一谈。普通内容许可也不能自动推导为任意重写/永久 RAG 库许可。Google 提供 Maps Grounding Lite，特定条款对与任意 LLM 结合生成输出有明确条件与源链接要求；本轮未将其实际接入。[总条款 §3.2.3](https://cloud.google.com/maps-platform/terms)、[Grounding Lite 特定条款 §10](https://cloud.google.com/maps-platform/terms/maps-service-terms)

**地区判断：** 官方 coverage 表列 China 的底图、地理编码、驾车、步行等有覆盖，但没有把公交覆盖列在该总表中；这不等于目标城市公交、评论或内地网络访问已经验证。Billing 文档又提示部分服务地区限制。应将“数据覆盖”“网络可达”“账户付款资格”“许可允许”四项独立验收。[Google coverage](https://developers.google.com/maps/coverage)、[Cloud Billing 地区](https://docs.cloud.google.com/billing/docs/how-to/create-billing-account)

低集成成本选择：Google Maps URLs 无需 API Key，可跳转搜索/路线；它不向本 App 返回评论或结构化交通数据，内地可达性也未验证。[Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)

### 5.2 高德/百度也不是无条件可缓存的公共数据

高德协议对未经授权的提取、抓取、预读取、存储、缓存、独立再展示和制作数据库有明确限制，版权/审图等归属不能遮挡。百度条款同样限制未经授权的原始数据提取、缓存和脱离服务展示。**不能因为 Google 有缓存限制，就推导高德/百度 API 数据可以无限下载、长期建 POI 数据库或铺在任意底图。** 使用其授权 SDK/API 的正常展示，与抓取完整数据集，是不同用途；离线行程、跨供应商地图展示、长期保留路线矩阵要按实际许可确认。[高德条款 §4.12/§7](https://lbs.amap.com/pages/terms/)、[百度条款 §3.3](https://lbsyun.baidu.com/docs/pcsa?title=law/open/law)

工程建议：自有用户偏好、行程顺序、预算、锁定条件、用户手动输入可独立保存；供应商数据带 `provider,fetched_at,expires_at,attribution,storage_policy`，避免默认写入永久业务主表。对高德/百度没有核实到统一允许的缓存 TTL，不能任意指定“24 小时一定合法”。

### 5.3 和风

来源文字与 API `metadata.attributions` 需要跟随天气数据展示。官方鼓励合理天气缓存，但禁止批量抽取/存储完整 GeoAPI 数据。官方建议分钟降水缓存 5–10 分钟、小时预报 30–60 分钟、预警 5–20 分钟；这些是建议，并非任何场景都合适。天气重规划应记录发布时间、查询时间与预测时段，过期或接口失败必须降级。[归属](https://dev.qweather.com/docs/terms/attribution/)、[缓存建议](https://dev.qweather.com/docs/best-practices/cache/)

## 6. 优先落地顺序与必须做的实测

1. **账户能力试验**：高德个人 v3 POI/公交/步行、v5 权限；百度地点/公交；和风 JWT/Host。记录状态码、当前配额和认证到期，不记录真实 Key。Google 只在有效地区/付款资格成立后试验，当前不将其列作演示必需。
2. **本城字段矩阵**：选 20–30 个 POI 和 20 条 OD，覆盖景点、餐馆、酒店、地铁站、换乘、复杂出口。逐项检查字段有无、更新时间和正确性；人工对照官方场所/地图 App。出口与方向覆盖率按城市实测决定 UI 承诺。
3. **费用与调用数量**：20 个候选点有 380 个有向非自环 OD，多个出发时刻/交通方式会成倍增加。先筛候选、只查需要的边；不得用大量抓取或跨账号绕配额。公交矩阵和详细导航应分阶段查，合法缓存按供应商规则设置。
4. **天气闭环**：由小时降水/分钟雨势/预警触发“建议调整”事件，再计算后续路线；不要把高德每日天气文字包装为分钟级实况。极端天气不强行只优化景点数量。
5. **票务降级**：中期演示先做官方外链、学生票规则、手工核验日期和来源；预订权限未获批的按钮显示“前往官方预约”。已订酒店/火车/机票由用户输入并锁定时间。实际库存与交易作为后续独立里程碑。
6. **失败场景**：出口缺失、POI 无营业时间、无票价、地铁末班后、某 OD 无方案、天气过期、用户延长停留、供应商限流。禁止用 LLM 虚构字段把失败掩盖掉。

### 6.1 与竞品复刻需求的交叉检查

已读取同目录 [competitors.md](competitors.md)。目前没有必须否定的复刻需求，以下应在实现清单中标明数据来源和完成层次：

| 竞品值得参考的需求 | 本项目实现方式与限制 | 结论 |
|---|---|---|
| 地图＋行程＋AI、拖拽、锁定、修改、撤回、多人协作 | 属于自有状态/交互设计；地图仅显示供应商授权内容，协作与撤回需自己实现 | 可做，不应归功于某个地图 API 自动具备 |
| 评分、评论、照片 | 地图评分/照片可按权益查询；完整 UGC 不可由 rating/comment_num 推导；Google 最多 5 条、需归属与独立许可策略 | 卡片可以参考，数据深度必须缩小或申请授权 |
| 酒店位置比较、酒店卡片/订单导入 | POI 地图位置＋用户自填/导入住宿信息可做；自动比价、日期房态、取消政策另需 partner API | UI 可复刻，实时房态不是当前已接入能力 |
| 门票预订入口 | 官方/联盟外链可做；验证城市、地址、景点和商品身份；实时库存与订单另审批 | 不能因按钮存在就报告站内预订闭环 |
| 详细公交与出口 | 接口字段＋MCP 样本支持部分细节；MCP 实测入站泛称、缺车费；逐段及计划时刻仍须实测 | 按可用字段展示，不能保证所有出口/费用完整 |
| 截图/链接/订单识别 | OCR/LLM 提取＋用户确认＋地点检索消歧；不是地图 API 自动附带；用户订单记录与供应商库存分开 | 可独立实现，保留来源、置信/缺失状态和人工改错 |
| 雨天/堵车后调整 | 天气、路线时间变化提供事件；自己冻结已完成与锁定事项、优化后续、显示差异/撤回 | 可研究，不能把竞品宣传或天气 API 当作已验证自动监控 |

竞品代理复核的 Wanderlog Eiffel Tower 页面出现巴黎地址/官方票务与 Macao Traveloka 商品混合的单页样本（原图见 competitors.md），应加入**同名/跨城市商品消歧**测试。只表明该样本关联有疑点，不泛化为平台普遍错误；有真实供应方链接也不等于推荐对象正确。

## 7. 给中期汇报可直接采用的证据表述

目前完成了地图、交通、天气与票务供应商的官方文档核验，并通过现有高德 MCP 对成都两个地点、一个公交 OD 和天气做了有限真实查询，观察到了方向、部分出口和步行步骤，也发现消费/车费缺失与入口号不完整。内地单城 MVP 拟使用一个本地地图体系完成地点与公交/步行规划，接入逐小时天气辅助重规划；复杂票务先用官方跳转与用户已订行程输入。当前尚未完成团队自有 REST/APP 集成、城市覆盖测试或合作票务生产审批，因此不能报告出口信息完整率、实时公交延误能力、真实库存覆盖率或已经可直接完成预订。
