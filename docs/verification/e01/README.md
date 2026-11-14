# E01 地点内容、评论与外部跳转核验

核验日期：2026-11-13（Asia/Shanghai）。仅 E01；产品运行时代码未改、未发布。工作分支 `codex/e01-source-verification`。已读取最新版 Notion 执行清单及 17/18/19 页、参考页、README、PROJECT_STATUS、协作流程和实际代码。

## 当前结论

最新结论见 [美团/飞猪选择与编排交接](SUPPLIER-SELECTION.md)。用户决定以实际通过能力为边界，不联系官方：美团作为可选酒旅顾问，评论获取在当前接入中标为不支持；优先验证飞猪结构化候选工具的后端适配。两者均不作为原始评论源。高德基础字段、官方事实和国内具体地点网页继续复用；真实评论产品能力仍缺。11月14日用户已回传真机Chrome截图及报告：高德/点评网页身份通过，按网页引导进入App；飞猪在Chrome需淘宝登录，在微信能进入飞猪小程序，按渠道有条件可用，不把探针或方案写成产品已完成。

连接术语、401的证据边界和各类实际返回摘录见 [CONNECTIONS-AND-EXAMPLES.md](CONNECTIONS-AND-EXAMPLES.md)；真机报告见 [mobile-device-results.json](mobile-device-results.json)。Node CLI与官方CLI是同一工具；纯Bearer是助手的简化诊断请求，不是官方保证的等效接入路径。

远端 main 与本机起点均为 `f02c60ef28f808edd637d1daba7b9941248edf19`；PR #44 仍 open、未合并。#38–#43 已合入的地点、地图和路线成果复用。开工时没有受跟踪改动，既存未跟踪文件全部保留。本次文件只是探针、核验结果和 E02 交接，不是正式卡片接入。

## 真实数据与来源

承接 19 页上一轮三类地点 6 次高德 v3/v5 查询，本次只补 2 次：四川博物院关键词定位、蜀大侠总府路店 ID 详情，均返回 `status=1/info=OK`。确认博物院 ID `B001C7Y7I2`、餐厅 ID `B0FFH60U82`；馆方 website 独立核对为 `scmuseum.cn`，餐厅 website 缺失。电话、评分、开放信息可复用 v3；餐厅人均是参考消费，不能当门票或实付。供应商电话/时刻与官方信息有差异时保留来源，不能静默覆盖。

- 四川博物院[官方概况](https://www.scmuseum.cn/About/Survey)、[参观指南](https://www.scmuseum.cn/Visit/Guide)、[导览](https://www.scmuseum.cn/Service/JJDL)已实际渲染核验。可据事实写短简介；常规周二至周日 09:00–17:00、周一闭馆且法定节假日例外；公众号预约、携带有效证件、按预约时段入馆及特殊人群例外都有原文。导览页有官方讲解提前 3 天预约、志愿讲解和语音导览。不要由本次指南中没有的内容推出“禁止拍照”等规定。
- 博物院网页是动态页面，单纯 HTTP 200 的初始 HTML 只有标题。浏览器实际观察到 GET `queryOpenInfo` 和 `queryArchivesByNo/Survey` 的公共内容响应；可评估窄范围提取器，但这是网站内部请求，不是有稳定契约的第三方 API。E02 可先用带核验时间的人工事实摘要，定期复核官网；不需要先接全网抓取。
- [蜀大侠官方门店目录](https://www.cd-sdx.com/store/map)核对到了总府路店、商业场街 1 号。目录为附 115，高德/携程显示 2 层，具体入口需核对。目录不提供该店订位规则、实时排队或菜单定价；全国加盟热线不是门店订位电话。餐厅简介只能写到已核验品牌、店名、品类和位置，不能把品牌宣传或邻店政策当本店规定。
- 两个携程原站都实际显示点评区；这说明原站有评论，不代表已取得本项目再展示授权。搜索快照和实时页面的评分/数量/“今日开放”不一致，不能保存为长期事实或据此答复访问日是否开门。

字段和受控来源详见 [source-catalog.json](source-catalog.json)，实际观测元数据见 [observations.json](observations.json)。不保存第三方评论原文。

## 国内评论权限：前轮美团 4 次核验记录

[美团官网](https://developer.meituan.com/)现列出个人开发者 MCP/Skills 入驻。[官网 Skill 12](https://developer.meituan.com/ai-hub/skill-list/detail/12)引用 `@meituan-travel/travel-cli`。公开页面的浏览器访问遇 WAF 456，未绕过；使用官网索引及其明确引用的已发布包核对协议。只下载、审阅 CLI 代码，没有安装或执行包。

用户将 Token 配置到本机后，向其固定官方端点发了景点/餐厅各两次只读请求：

```text
POST https://mcp-open-cater.meituan.com/v1/api/voyage/openapi/query
Authorization: 服务端读取，不输出
Content-Type: application/json
首轮字段：city, query
补查字段：city, query, originQuery, channel="default"
```

旧 CLI `travel-cli@1.0.16` 的发布包 SHA-1 与 npm 元数据一致；补查使用已审阅 `ht-ai@0.0.6` 的 default channel 约定，没有冒用其他合作方渠道。4 次均 HTTP 200、`code=0`；响应为 `{result,data:string,agentHint,errorInfo,code,msg}`，**data 是旅行问答文字，不是原始评论列表**。

- 景点首轮给出 2 段声称为游客评价的文字及作者/日期，但没有 reviewId、原文链接、逐条评分。补查这些证据后，接口把原始评论、作者、日期、评分和链接全部列为未提供。首轮文字不得进入正式评论卡，不能据其格式或提供方身份推定是真实可追溯 UGC。
- 餐厅两轮均明确没有可核验评论。个人 Token 通过酒旅查询鉴权，不等于拥有企业到餐评论接口权限，更不代表任意餐厅都覆盖。
- 官网入口宣传免费接入，接口响应不包含账号额度、计费账单或再展示/缓存/模型使用许可。本轮未购买套餐、未下单；不能据 HTTP 成功或首页文案断言账号调用永远免费。后续助手已直接检查登录控制台，见下文补核验；不再要求用户查看后台，也不联系平台追问未知信息。

实际响应结构与时间见 [首轮元数据](meituan-results.json)、[补查元数据](meituan-provenance-results.json)。为了避免未经许可复制评论，没有把原文写进 Git/Notion、行程、离线缓存或模型实验事实包。

[美团企业到餐文档 §2.4](https://h5.dianping.com/app/bep-docs/sky-doc/canyinopenapi/daocan_api.html)确实列出 `POST /openapi/daocanPoi/reviewList`，需要平台分配的 token/sign/aesKey、entId 以及 shopId/deviceId，返回 nick/score/time/content/photo_urls/scores。项目没有这组企业凭据，未伪造签名调用；费用、对外展示、缓存和模型使用权限也未获确认。[服务零售评价](https://open.dianping.com/)主要描述商家客情维护，不能当餐饮任意店铺的消费者数据许可。

携程[开放平台](https://ttdopen.ctrip.com/apiplatform/help-detail.do?no=88)主要面向供应/分销合作；本次没有取得可用的个人景点/餐厅评论 API。其[分销资料公告](https://piaovip.ctrip.com/)明确限制协议外取用、缓存及接口外内容，不能拿公开评论网页替代授权接口。尚无授权证明的爬虫代理、网页内部评论接口不纳入可接方案。

当前可行替代有两条，均须满足原“真实评论”验收：取得明确允许网页再展示的国内数据合作授权；或经真实到访者同意由项目直接采集景点/餐厅评价，记录作者、到访/发表时间、内容与展示授权，并标“本项目采集”。后一条本次尚未采集，不是用模型编写评价或仅外链替代。

Tripadvisor 留作境外/授权备选。本次读到 Discover 条款 §3.1.2 将普通 Grounding 许可限于内部、非面向消费者的非商业测试；用户可见的 AI 使用需另行协议。还有限制内容存储、动态加载和署名/回链要求。其一次性 1000 billable entities 免费额度、随后起始 $0.015/entity 是公开方案而非当前账号报价，不构成选用建议。详见[条款](https://docs.terra.tripadvisor.com/docs/api-master-terms)、[计费](https://docs.terra.tripadvisor.com/docs/usage-based-pricing)、[缓存](https://docs.terra.tripadvisor.com/docs/caching-policy)、[评论展示](https://docs.terra.tripadvisor.com/docs/review-implementation-policy)。

## 地点外跳与后备

[browser-results.json](browser-results.json)保留 10 个最终网页样本（桌面 Chrome 或桌面 Chrome 手机模拟，均不是真机）。携程景点 `85913`、餐厅 `15286781` 的 PC/移动页均匹配地点；餐厅移动页需要等待动态内容，最初 2 秒观察不足，延长等待后核验通过。点评 `67408602` 在手机模拟中显示总府路店，在另一访问方式中触发验证，须记录渠道差异。

高德 `poidetail?poiid=...&callnative=0` 实际重定向到相同 POI 的详情路径，随后验证码拦截；只算路径匹配。导航 URI 保留起终点和方式并打开路线页面外壳，实际路线结果没有验收。`callnative=1` 只是尝试调起，见[官方详情 URI](https://developer.amap.com/api/uri-api/guide/mobile-web/information)、[导航 URI](https://developer.amap.com/api/uri-api/guide/travel/route)。Android 官方 POI 协议为 `amapuri://poi/detail`，不要和关键词搜索 `androidamap://poi` 混同。

美团查询返回的短链最终是 `call-native/meituan.html` 的 App 中转页，携带餐厅美团 `93123362` / 景点 `163078447`，没有可读地点内容。回答中另给的 `https://www.meituan.com/scenic/detail/163078447` 实测 **404**，禁用。不能把“供应商 AI 给了 URL”当核验通过。美团 POI ID 与点评 shopId 分开存放。

E02 使用已核验的具体携程/点评网页；高德保留 App 尝试和独立可见的网页后备。网页遇验证时可提供另一已核验平台、官方来源与复制地址。没有具体地点页时只能标搜索/首页，不得编造深链。第三方 App 的成功调起需真机判断，点击事件或 `visibilitychange` 都不是成功证明。

## 前轮留项与最新处理

用户已配置美团 Token，11月14日已提交七张手机截图及测试报告。原先待真机反馈的状态更新如下：

1. iPhone/iOS界面、Chrome（具体型号/系统版本未报）：高德四川博物院及点评总府路店网页可读，用户报告按网页引导可打开App；飞猪链接需登录并转淘宝，微信入口可进入飞猪小程序。属于当前设备/渠道有条件通过。Android、未安装场景及集成后返回旅行助手状态尚未测试，留后续验收；不要求用户重复注册、卸载或当前继续测试。
2. 美团控制台已由助手登录核验，用户不再需要发截图；按最新决定不询问平台，未知权限不纳入能力边界。原始评论明确不支持，不再作为等待开权的任务。本轮没有代发消息。
3. 国内原始评论许可或项目真实评价采集证据。若未拿到，E02 可以推进已就绪字段和外链，评论状态显示未接通，核心评论验收仍开放。

### 登录控制台后的补核验

同日用户亲自登录独立 Chrome 后，已读取 Token 管理、账号信息、个人接入指南和酒旅 Skill 详情，并核对正常页面加载的 Token 列表字段。当前“旅游Agent”的脱敏前后缀与本机配置匹配；指南说明每账号最多 5 个 Token、长期有效，列表元数据 `expirationTime=-1`。编辑窗口只有名称，已取消；Token 数量上限不是调用额度。

指南列出景点推荐、酒店推荐、行程规划和火车票查询；Skill 管理还可见跑腿、优惠助手，但目录可见不证明这些服务都已获调用权限，本次没有测试 E01 以外业务。当前酒旅查询的实测权限依然是先前 4 次成功请求，没有找到原始评论的授权范围或开通项。

个人页面及正常列表响应没有 QPS、日/月额度、余额或收费字段；页面配置中的 API 计费入口访问后返回首页，未拿到本账号账单或配额。官方 Skill 说明要求完整保留输出、价格原样、评分等按要求标注来源；这不构成任意拆字段、改写、缓存或转载原始评论的许可。E02 若采用它生成的整段酒旅回答，需要按该说明设计，详情卡字段抽取和另一个模型改写则还需确认。

上述登录检查补齐了 Token 有效期、可见能力说明和输出条件。此前准备的[询问稿](meituan-support-inquiry.txt)已按用户决定停止跟进，仅作历史存档，未发送；不再把官方答复列为前置。美团原始评论不支持，未知调用额度不作保证。证据见 [meituan-console-audit.json](meituan-console-audit.json)，不含账号标识、手机号、Token、Cookie 或导出的登录状态。后续飞猪对照、真实配额和当前选择见 [SUPPLIER-SELECTION.md](SUPPLIER-SELECTION.md)。

## E02 实施交接

复用 `lib/place-service.mjs`、`public/demo/places-client.js` 和现有详情/导航 UI；先补电话/经核对的官网、字段级来源、官方事实和平台映射。不要重做地图或把 v5 迁移当必要前置。预制问题按当前地点/访问日期检索同一事实包；简介概括与一般建议分清，供应商 UGC 没有许可不传给用户可见模型。

新增资料使用 `value/source_url/provider/checked_at/published_at/valid_from/valid_to/missing_reason`。评分保存自己的 provider/scale/count，缺评论不得伪造数量；评论状态区分未配置、无评论、未授权、临时不可用和来源未验证。价格标单位与参考性质，建议停留不冒充官方要求。评论不进入 localStorage 行程、分享载荷、PWA 或固定实验数据。

探针复跑（真实 API 会消耗账号额度）：

```sh
PLAYWRIGHT_MODULE_PATH=/path/to/playwright-core node scripts/verify-e01-links.cjs
python3 scripts/probe-e01-meituan.py
python3 scripts/probe-e01-meituan.py --live --followup
python3 scripts/probe-e01-travel-suppliers.py --provider flyai
python3 scripts/probe-e01-travel-suppliers.py --provider meituan
```

默认 Python 命令仅检查配置是否存在，不输出 Token。`--live` 才发送两次请求；`--inspect` 仅临时查看脱敏响应，不保存正文。Token 只读本机 `.env.local` / 服务端环境；当前产品没有因此新增公开调用端点。此次已运行探针并检查 Python/JS 语法、JSON 格式与差异；未重跑产品构建和全套单元测试，因为运行时代码未改。

新增供应商探针同样默认不发请求。飞猪实查需另传 `--live --flyai-cli /path/to/official-1.0.16.cjs`，可用 `--cases poi,hotel` 限定案例；脚本校验本次官方固定发布包的文件哈希，默认7个案例，且不会安装客户端。美团新探针 `--live` 默认2个规划案例。日期固定为本次11月21日，过期后须先按官方参数审阅并更新，不能把旧日期失败当作服务不可用。
