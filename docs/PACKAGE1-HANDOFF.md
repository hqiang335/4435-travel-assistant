# 第一包：统一行程数据与真实地点

对应 Issue #4、#5；实现提交见 [PR #38](https://github.com/hqiang335/4435-travel-assistant/pull/38)。状态以本文末尾验证记录和 PR 为准。保留现有手机界面，A 可在接口稳定后替换视觉与交互。

## 给初学者的体验顺序

1. 按 README 启动本地预览。已有旧进程时，先在其终端按 Control+C，再启动，才能加载新增后端接口。
2. 打开成都原行程，查看自己的停留时间和行程修改号是否保留。
3. 点击“新建”，填杭州、一天、人数和每日时间。首日可填 13:00 开始。
4. 切到“候选地点”，输入“西湖”，点击搜索。看到的是高德真实候选，搜索不会自动把第一条排进计划。
5. 点名称看地址、评分、开放时间原文、照片、来源及查询时间；缺失字段明确提示。
6. 选定候选后点“排入”，选择天数；刷新页面再核对该活动仍在。
7. 打开“更多 → 我的本机行程”，重新打开成都旧行程。再新建南京三天，试首日下午和末日上午。

行程仍只存在当前浏览器、当前网址中。线上和本地各保存各的；未使用 D1，不会自动同步。行程修改号是修改计数；当前每份行程仅保留一次撤回。

## 同一份行程结构

`schema: 2` 是数据格式版本；`version` 是行程修改计数，两者分开。

- `id`：每份计划独立 UUID；新建不覆盖旧计划。
- `city / timezone / currency / party`：城市、Asia/Shanghai、CNY、人数。
- `days[]`：连续日期，每天一个 `day / date / start / end`。开始结束为当天分钟数，支持首末日半天。
- `activities[]`：保留活动 ID、引用地点、天数、停留、固定时间、锁定原因与完成状态，兼容现有规则功能。
- `place_refs`：每个地点的提供方 ID、城市、坐标系和选中名称等轻量引用。地址、评分、照片、开放时间和位置来自本次联网查询，不永久复制为浏览器 POI 数据库。
- `paid[]` 与 `budget / budget_scope`：已付费用和每人预算；缺费用仍是未知。
- `route_source`：旧成都示例是 fixture；新计划的真实路线未接通，缺路段使后续到达时间待核验。

示例：[成都两天](../examples/trips/chengdu-2-days.json)、[杭州一天](../examples/trips/hangzhou-1-day.json)、[南京三天／首末半天](../examples/trips/nanjing-3-days-half-days.json)。

旧 v1 计划迁移时保留活动和修改号；原存储键不删除。旧格式没有日期，迁入的演示日期带 `legacy_demo_unconfirmed`，界面明确提示待确认。

## A 可以调用的地点接口

搜索：`GET /api/places/search?city=杭州&q=西湖`。后端工具 `resolve_places({city,text}, env)` 与 `get_place_details({city,provider_id}, env)` 复用同一处理逻辑，不另发内部 HTTP 请求。

返回 `ok / city / query / candidates / status / requires_selection / rejected_count`。每个候选带 `provider_id / name / city / city_match / address / district / location / category / rating / average_spend / photos / opening_hours / ticket_price / source / missing_fields`。

详情：`GET /api/places/detail?city=杭州&id=提供方ID`，返回 `{ok:true,place}`。城市或 ID 不匹配拒绝返回可关联地点。

`location` 明确经度、纬度和 GCJ-02；地图只画顺序虚线。`average_spend` 是商户人均，`ticket_price` 保持 null，不把人均当门票。营业文本尚不作为已核验的开放时间约束。

失败返回 `{ok:false,code,message}`：输入无效 400、跨站请求 403、地点／城市不匹配 404、配额或调用频率 429、上游不可用 502、未配置 503。界面保留现有行程和可重试入口。

服务端使用 `AMAP_WEB_SERVICE_KEY`。搜索需点击提交，不随输入逐字发送；每个运行实例有最佳努力的每 IP 30 次／分钟限制，不是跨实例的全局预算上限。单次搜索最多 10 个候选，不自动翻页。

## 文件与后续分工

- `public/demo/trip.js`：通用结构与旧数据迁移。
- `public/demo/trip-store.js`：本机多行程与一次撤回，后续云端存取可沿同一数据格式扩展。
- `public/demo/core.js`：时间、费用和规则候选；`routes.js`：旧示例矩阵与未知路段边界，真实路线留给第二包。
- `lib/place-service.mjs`：服务端高德查询、归一化、城市校验。
- `public/demo/places-client.js`：前端请求和仅本次会话的详情数据。
- `map.js`：真实位置、标记与选中；`app.js`：保留原风格的最小可用操作入口。

A 可以先读取这份契约和样例，再调整界面；双方同时修改 app.js／core.js 前约定先后。天气、模型、路线、云端分别属于后续工作包，不借第一包测试结果声称已完成。

## 验证记录

2026-11-05，本地开发分支实际完成：

- `npm test`：36 项通过，包含旧有 15 项，以及迁移、多城市保存、日期／时段、旧标签页冲突、容量失败、地点契约和缓存响应生命周期。
- `npm run build`：通过，构建产物识别两个新增地点路由。
- `tests/browser.cjs`：旧地图双向选中、规则差异／接受／持久化撤回、编辑、未知路线、只读快照、安装说明、离线界面通过。
- `tests/package1-browser.cjs`：旧 v29／135 分钟保留，独立杭州一天、首日 13:00、高德搜索／详情／手动排入／刷新、切回成都、南京三天末日 12:00、1440 与 390 宽度无横向溢出通过。
- `tests/package1-map-browser.cjs`：杭州真实地点重开后查询详情并显示地图标记；地图与卡片选中一致。模拟地点服务 503 后，原存储完全相同，界面显示重试信息。
- 实际接口：杭州“西湖”返回 10 个候选、详情 HTTP 200／GCJ-02／门票 null；南京“博物馆”返回歧义候选并要求手动选择；漏填城市 HTTP 400；跨城详情 HTTP 404。
- 截图反馈修复：Service Worker 在返回响应前同步 clone，用 waitUntil 跟踪缓存写入，写入失败不阻断在线响应；更新为 shell-v4。`tests/cache-browser.cjs` 验证两次受控刷新、六次并发读取、缓存内容及离线重开，后台异常为 0，保存行程未改变。高德 SDK `/_AMapService/v3/log/init` 的精确代理路径已补齐；复测两次均 HTTP 200，底图正常，无页面／后台异常。标准 mobile-web-app-capable 标签已补齐；本地预览需重启进程加载后端改动。

脱敏结果汇总：[package1-results.json](verification/package1-results.json)。浏览器截图保存在本机忽略目录 `qa/package1/`，其中 `hangzhou-real-map.png` 为实际新增地点的地图结果；`real-place-detail.png`、`desktop-search.png` 和 `mobile-search.png` 展示真实接口详情及响应布局。

GitHub 远端检查单独记录：首个功能提交的 [Actions 运行](https://github.com/hqiang335/4435-travel-assistant/actions/runs/42038340361) 返回 `startup_failure`，未创建任何测试任务，重试被 GitHub 拒绝。工作流与此前通过的 main 相同，两个固定 Action 的提交均仍存在；接口未返回更具体的启动原因。因此本地 30 项和构建通过不能写成远端 CI 通过，合并前需查看 PR 最新检查并处理。

尚未验证：真正手机硬件、另一人只凭契约的独立接入、生产 Worker 新路由、线上旧数据迁移。模型／天气服务文件随其实际工作包实现，当前没有伪造可用工具。现有高德 Key 的控制台配额仍需人工核对。PR 不自动关闭 Issue #2、#4、#5，需按原协作流程完成 Review、合并及发布后验收。
