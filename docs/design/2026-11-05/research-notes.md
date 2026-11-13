# 11月3日至4日设计研究摘要

研究者 Jiahong CHEN。下述竞品行为为本人提供的试用记录；不是本次 AI 独立重复验证或竞品官方能力保证。AI 已读取更新后的 Word 文本和嵌入截图。两个分享链接在本次网页读取中不可访问，因此没有宣称完整浏览其中的行程或付费功能。

## 11月3日 v1 的五项观察

1. 希望卡片带地点小图。主观视觉偏好；本次用插画占位验证密度。
2. 准星按钮意义不清、按后重置缩放。v1 源码实际上是“显示全部地点”；本次把总览和示例位置拆开，不假装已有 GPS。
3. 点击午餐等卡片会选中点位，却把列表回到开头。用户有前后截图，本机 v1 曾复现滚动位置从 425 变 0。
4. 字偏小。优先抬高站名、主要按钮与表单字号，简化头部和重复导航；暂不做额外字号设置产品。
5. 收藏／取消收藏也回到列表头。用户有前后截图，本机 v1 曾复现滚动位置从 960 变 0。

用户明确“更多”里的待开发功能不算缺点。v1 的多停留规则已有候选对比、保留、接受与持久化撤回；本次保留其流程，不误报为全新能力。

| 证据 | 前 | 后 |
|---|---|---|
| 点击卡片 | [原截图](references/v1-select-before.jpg) | [原截图](references/v1-select-after.jpg) |
| 收藏 | [原截图](references/v1-favorite-before.jpg) | [原截图](references/v1-favorite-after.jpg) |
| 地图控制 | [原截图](references/v1-map-control.jpg) | |

## 六组视觉参考

下列图片均从用户提供的 Word 提取，仅保留为研究引用；未作为 Demo 地点照片或产品素材使用。Word 未提供 Mobbin 具体 screen URL，保留产品入口并如实注明，未杜撰深链。Transit 与 Google Maps 作为同组交通／详情参考。

| 组 | 原链接及截图 | 用户喜欢的元素 | 本次处理 |
|---|---|---|---|
| Waze | [Mobbin 产品入口](https://mobbin.com/) / [Waze](https://www.waze.com/) / [截图](references/ref-waze.jpg) | 用事件图标表达路况、路线与底图对比 | 仅借助图标和标签表达已知状态；实时施工／拥堵不实现 |
| Transit / Google Maps | [Transit](https://transitapp.com/) / [Google Maps](https://maps.google.com/) / [交通截图](references/ref-transit.jpg) / [详情截图](references/ref-google-maps.jpg) | 下一站信息突出、地点详情按需展开 | 当前站摘要和独立详情；自动到站、预订尚无数据 |
| Waymark | [Dribbble](https://dribbble.com/shots/27695612-Waymark-Trip-Planner-App-UI) / [截图](references/ref-waymark.jpg) | 暖米白、深色字、少量强调、小图时间轴 | A 配色和缩略图层级；没有整屏复刻 |
| Travio | [Dribbble](https://dribbble.com/shots/27734500-Trip-Planner-Map-Mobile-App-UI-UX) / [截图](references/ref-travio.jpg) | 地图面积大、行程在下方 | B 默认 37% 面板并可展开，删重复信息条 |
| Travel Planner | [Dribbble](https://dribbble.com/shots/26783573-Travel-Planner-App) / [截图](references/ref-travel-planner.jpg) | 时间顺序和短活动信息 | 保留实用时长／预约，遵从用户倾向不加 AI 景点简介 |
| SkyTrip | [Dribbble](https://dribbble.com/shots/26493430-SkyTrip-Modern-Flight-Booking-and-Travel-App-Design) / [截图](references/ref-skytrip.jpg) | 同位置的时间、耗时、费用便于比较 | 两个候选卡并列，同屏给出休息、午餐与固定项 |

## 11月4日竞品流程归纳

分享行程：[Wanderlog 成都](https://wanderlog.com/plan/uhslvpstzyxcmgyi/trip-to-chengdu/shared)、[圆周旅迹](https://www.pitravel.cn/plan/journey/7704594244371386867?lang=cn&source=pcwebshare)。以用户笔记为依据；由于 Word 选择以文字总结操作而未附每个动作录屏，本记录也不把它补写成逐帧独立观察。

### 建行程和安排地点

- Wanderlog：先选目的地，看地点／吃住及行程内容，将想去点存入 Places to visit；选择几个点再分配给某一天。
- 圆周旅迹：可手工添加点，也可由 AI 出行程；本次用户先手工添加以理解结构。
- 借鉴 1：候选库与当天安排分开，先收集、后分日。Demo 地点库有收藏和批量排入日期，新建入口可创建空白样例。

### 地点卡片和详情

- Wanderlog：卡片可看开放时间与简介，详细页有 about／book／reviews／photos，add cost 会带入地点与时间。用户对其冲突防护仍不确定，因此不写“竞品没有冲突防护”。
- 圆周旅迹：用户记录交通／住宿可由截图识别或手工录入，预订入口可跳外站或小程序；[用户截图](references/pitravel-booking-link.jpg) 实际展示的是携程外站入口，不等于本项目有预订能力。
- 借鉴 2：主卡片少信息，详细字段和费用录入在按需弹层，预填已知上下文。缺数据有状态，不挤入一整套标签与评价。

### 地图与日程联动

- Wanderlog：用户观察到日期用不同颜色，编号表达地点顺序；点击点可显示该点详情及当天路线。拖拽排序、删除、撤回可参考；付费路线优化未体验，不作依据。
- 圆周旅迹：用户观察到每日点用带方向的连线串联，选定天会突出对应路线。
- 借鉴 3：日期、点位编号和日程共享选择；地图点选定位卡片，卡片选中不丢当前阅读位置。本次示意线仅表达顺序，不能充当真实道路。

### 暂不进入视觉 Demo 的想法

用户赞赏的 AI 推荐／检索口碑／直接加点／自动备注／候选规划、截图识别、车次号检索、照片空间、清单、便签、在线预订、实时拥堵和到站提醒，作为未来设想保留。部分超出现有 R01–R08 排期，需后续取舍；本次不实现、不写为已接通。

Wanderlog 的 [AI 加点截图](references/wanderlog-change-record.jpg) 只作“修改有摘要、可查看变化／撤回”的交互参考，不当作本项目调用模型的证据。v1 已有类似的确认闭环，本次复用并把真正的差异提前展示。
