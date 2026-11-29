# 长隆与五城票价回归：搜索、取证与最终展示

回放广州长隆 11 月 25 日为 11 月 26 日进行的查询，以及五个城市 11 月 18 日的票价查询。六题都是地点卡入口，原始问题为“票价信息”。本报告各组使用原采集时的业务日期和同一批历史资料，外部网络请求数为 0。

- **原始联网答案**保存在各日志的 raw_archive_answer。11 月 25 日长隆真实请求为高德 1 次、Search 2 次、Fetch 3 次、写作及复核模型各 1 次。原始成稿有 0 行票价。
- **严格产品回放**运行正式聊天入口，按工具、URL、请求体签名及出现次数匹配历史响应。旧版长隆快照没有模型响应；新版六题都因搜索词新增日期而缺少精确响应。未成稿表示记录不足，不能给完整线上流程计成一次失败或将其记为正确拒答。
- **阶段对照**让新版的首批平台、通用搜索各取旧版同阶段原样结果，研究、筛选、补查和渲染仍由新版执行。新增子园查询、日历、模型没有录制就不能假装成功。此组能解释工具次序与证据去留；新搜索词实际会搜到什么，需要未来已开售日的盲测。
- **逐页全量诊断**将全部 66 条历史 Search 候选和 Fetch 正文逐条交给两版解析器，包括真实流程曾经跳过的页面，并独立合并证据。下表将全量诊断行数与产品成稿行数分列。原文位置、原请求、每次接收/合并/拒绝原因及正文哈希可查[逐网页对照](corpus.md)和[机器可读详情](corpus.json)。

## 逐景区结论

| 地点 | 原始联网可见价格行 | 旧版严格回放行 | 新版严格回放 | 新版阶段对照可见行 | 全部网页目录行，旧→新 | 判读 |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| 广州长隆旅游度假区 | 0 | 未成稿 | 未成稿 | 25 | 0→25 | 参考价召回改善；指定日证据仍缺 |
| 上海迪士尼乐园 | 8 | 8 | 未成稿 | 8 | 10→8 | 商品语义改善；早鸟覆盖减少 |
| 红山森林动物园 | 5 | 5 | 未成稿 | 1 | 11→2 | 排除严重串票；普通票种减少 |
| 颐和园 | 1 | 1 | 未成稿 | 未成稿 | 1→0 | 移除不当来源；有价覆盖退步 |
| 苏州博物馆(本馆) | 3 | 3 | 未成稿 | 未成稿 | 3→0 | 阻止严重误报；免费规则仍缺 |
| 小河历史文化街区 | 0 | 0 | 未成稿 | 1 | 0→1 | 免费入场线索改善；须保留渠道与适用边界 |

“可见行”统计以粗体票种开头的明确价目行。小河的免费入场算一行。阶段对照中的所有历史样本均未产生明确的选日商品价行；由原运行时长也不能估算今天的新流程耗时。

## 逐次调用与证据传递

### 广州长隆旅游度假区

同一去哪儿 URL 的三份不同正文命中简称，保留不同园区和商品。25 行都是平台起价。原版实查只把高德地点交给写手。新版按缺口分别查野生动物世界、欢乐世界和飞鸟乐园，水上乐园列为本轮未追查，三个新查询都没有历史录制。返回起价不证明 11 月 26 日价格或开放。香港聚合页读取返回 404；永安页存在客群、外币和适用性问题，在这次受控路径中没有成为可用来源。

[旧版严格记录](replay/baseline-chimelong.json) · [新版严格记录](replay/candidate-chimelong.json) · [新版阶段对照](phase-replay/candidate-chimelong.json)

**旧版严格产品回放**（1 次高德、2 次Search、3 次Fetch、1 次模型）

1. 读取高德地点 B0FFFYPEE9，返回广州长隆旅游度假区、地址和空官网字段。
2. 搜索「广州长隆旅游度假区 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，收到 5 项。
3. 搜索「广州市 广州长隆旅游度假区 门票 票价 优惠政策」，收到 5 项。
4. 读取 [www.chimelongresort.com](<https://www.chimelongresort.com/hk/zh-hk/booking-aggregation?category=PARK&resort=GZ>)，HTTP 404，无可用正文。
5. 读取 [www.wingontravel.com](<https://www.wingontravel.com/discovery/scenic-xintian-21817/scenic-hezhou-4146/scenic-fuchuan-21878/scenic-guangzhou-chimelong-tourist-resort-10559608>)，HTTP 200，正文 1627 个 UTF-16 码元。
6. 读取 [www.chimelongresort.com](<https://www.chimelongresort.com/global/zh-cn/booking-aggregation?category=PARK&resort=GZ>)，HTTP 200，正文 368 个 UTF-16 码元。
7. 写作或复核模型，精确请求缺录制，未产生新文本。

旧版交到合成阶段的网页材料为 0 篇。

**新版严格产品回放**（2 次Search、1 次模型）

1. 搜索「广州长隆旅游度假区 2026-11-26 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，精确请求缺录制。
2. 搜索「广州长隆旅游度假区 门票 票价 优惠政策 2026-11-26」，精确请求缺录制。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

**新版阶段对照**（5 次Search、2 次Fetch）

1. 搜索「广州长隆旅游度假区 2026-11-26 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，借用原平台搜索结果，收到 5 项。
2. 搜索「广州长隆旅游度假区 门票 票价 优惠政策 2026-11-26」，借用原通用搜索结果，收到 5 项。
3. 读取 [www.chimelongresort.com](<https://www.chimelongresort.com/hk/zh-hk/booking-aggregation?category=PARK&resort=GZ>)，HTTP 404，无可用正文。
4. 读取 [www.wingontravel.com](<https://www.wingontravel.com/discovery/scenic-xintian-21817/scenic-hezhou-4146/scenic-fuchuan-21878/scenic-guangzhou-chimelong-tourist-resort-10559608>)，HTTP 200，正文 1627 个 UTF-16 码元。
5. 搜索「广州 长隆野生动物世界 2026-11-26 成人标准票 门票 官方 购票日历」，精确请求缺录制。
6. 搜索「广州 长隆欢乐世界 2026-11-26 成人标准票 门票 官方 购票日历」，精确请求缺录制。
7. 搜索「广州 长隆飞鸟乐园 2026-11-26 成人标准票 门票 官方 购票日历」，精确请求缺录制。

本轮子园补查未覆盖 长隆水上乐园；其余目标见上方实际发起的查询。

新版提交的网页材料为 广州长隆度假区 - 广州长隆度假区（46 块）。
采用票价目录直接展示，没有再调用写作或审校模型。


### 上海迪士尼乐园

旧版把 712.19 元起、1,243.82 元起都标成人票；新版对应一日和二日票，并保留下午场和连续两日的条件。两份新闻材料因来源资格被排除。最终旧答和阶段对照各有 8 行，内容不同。旧答中的 416.18 元早鸟线索不再呈现；没有证据证明这一组选日价、库存或成交价。

[旧版严格记录](replay/baseline-disney.json) · [新版严格记录](replay/candidate-disney.json) · [新版阶段对照](phase-replay/candidate-disney.json)

**旧版严格产品回放**（1 次高德、2 次Search）

1. 读取高德地点 B0KDJ78DYD，返回上海迪士尼乐园、地址和空官网字段。
2. 搜索「上海迪士尼乐园 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，收到 5 项。
3. 搜索「上海市 上海迪士尼乐园 门票 票价 优惠政策」，收到 5 项。

旧版交到合成阶段的网页材料为 上海迪士尼乐园 - 上海迪士尼乐园（11 块）；上海迪士尼门票价格，有变化 - 上海迪士尼门票价格，有变化（10 块）；上海迪士尼将增加更多中间票价等级，现行基础票、最高票价格不变（7 块）。

**新版严格产品回放**（2 次Search、1 次模型）

1. 搜索「上海迪士尼乐园 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，精确请求缺录制。
2. 搜索「上海迪士尼乐园 门票 票价 优惠政策 2026-11-18」，精确请求缺录制。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

**新版阶段对照**（2 次Search、1 次高德）

1. 搜索「上海迪士尼乐园 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，借用原平台搜索结果，收到 5 项。
2. 读取高德地点 B0KDJ78DYD，返回上海迪士尼乐园、地址和空官网字段。
3. 搜索「上海迪士尼乐园 门票 票价 优惠政策 2026-11-18」，借用原通用搜索结果，收到 5 项。

新版提交的网页材料为 上海迪士尼乐园 - 上海迪士尼乐园（11 块）。
采用票价目录直接展示，没有再调用写作或审校模型。


### 红山森林动物园

历史旧答含普通票和 898／658 元起的夜间活动商品。相同旧搜索结果送入新版后，成稿仅留上午场成人票 70 元，出处是去哪儿具体场次商品。50 元起的成人、35 元起的儿童线索也不再出现在答案，不能把全部减少都计成改善。66 元起是逐页全量诊断能抽出的第二行，实际阶段对照只展示 70 元。

[旧版严格记录](replay/baseline-hongshan.json) · [新版严格记录](replay/candidate-hongshan.json) · [新版阶段对照](phase-replay/candidate-hongshan.json)

**旧版严格产品回放**（1 次高德、2 次Search）

1. 读取高德地点 B001905DFY，返回红山森林动物园、地址和空官网字段。
2. 搜索「红山森林动物园 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，收到 5 项。
3. 搜索「南京市 红山森林动物园 门票 票价 优惠政策」，收到 5 项。

旧版交到合成阶段的网页材料为 红山森林动物园 - 红山森林动物园（6 块）；红山森林动物园门票成人票-08:30-12:29场【08:30-12:29场】（5 块）；红山森林动物园 - 红山森林动物园（10 块）。

**新版严格产品回放**（2 次Search、1 次模型）

1. 搜索「红山森林动物园 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，精确请求缺录制。
2. 搜索「红山森林动物园 南京 门票 票价 优惠政策 2026-11-18」，精确请求缺录制。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

**新版阶段对照**（2 次Search）

1. 搜索「红山森林动物园 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，借用原平台搜索结果，收到 5 项。
2. 搜索「红山森林动物园 南京 门票 票价 优惠政策 2026-11-18」，借用原通用搜索结果，收到 5 项。

新版提交的网页材料为 红山森林动物园门票成人票-08:30-12:29场【08:30-12:29场】（5 块）；红山森林动物园 - 红山森林动物园（8 块）；红山森林动物园 - 红山森林动物园（4 块）。
采用票价目录直接展示，没有再调用写作或审校模型。


### 颐和园

旧答给 20 元，引用携程游记。历史人工核验表明这一淡季金额能由政府公示核对。新版剔除了原引用，却没有把权威金额重新交付。阶段对照留下第三方票务页及官网栏目 3 篇，共 6 块；目录 0 行，回放环境未配置日历，后续写作缺录制。资料缺口已明确，用户仍未得到可核验的票价。

[旧版严格记录](replay/baseline-summer-palace.json) · [新版严格记录](replay/candidate-summer-palace.json) · [新版阶段对照](phase-replay/candidate-summer-palace.json)

**旧版严格产品回放**（1 次高德、2 次Search）

1. 读取高德地点 B000A7O1CU，返回颐和园、地址和空官网字段。
2. 搜索「颐和园 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，收到 5 项。
3. 搜索「北京市 颐和园 门票 票价 优惠政策」，收到 5 项。

旧版交到合成阶段的网页材料为 北京颐和园|每处细节都彰显东方美学（2 块）；颐和园门票-去哪儿网门票预订 - 颐和园（1 块）；颐和园门票-去哪儿网门票预订 - 颐和园（3 块）。

**新版严格产品回放**（2 次Search、1 次模型）

1. 搜索「颐和园 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，精确请求缺录制。
2. 搜索「颐和园 北京 门票 票价 优惠政策 2026-11-18」，精确请求缺录制。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

**新版阶段对照**（2 次Search、1 次模型）

1. 搜索「颐和园 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，借用原平台搜索结果，收到 5 项。
2. 搜索「颐和园 北京 门票 票价 优惠政策 2026-11-18」，借用原通用搜索结果，收到 5 项。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

日历阶段触发，目标为 [touch.piao.qunar.com](<https://touch.piao.qunar.com/touch/detail.htm?id=10204>)，状态为 reader_not_configured。此次没有执行真实浏览器选日。

新版提交的网页材料为 颐和园门票-去哪儿网门票预订 - 颐和园（1 块）；颐和园门票-去哪儿网门票预订 - 颐和园（3 块）；颐和园官网（2 块）。
写作输入的来源 ID 为 web-mwl1akws-7pv2n-web-1、web-mwl1akws-7pv2n-web-2、web-mwl1akws-7pv2n-web-3。


### 苏州博物馆(本馆)

旧答把黄牛新闻里的 168、100、50 元写成票价。阶段对照因属于代抢或倒卖新闻排除相应新浪、微信页，多项一日游商品也被过滤。已核的本馆免费规则没有进入该题答案。此前审计中实际取得本馆指南的是预约问题；这组输入只有票价问题留下的网页。阶段对照的写作输入没有来源，模型响应缺录制。

[旧版严格记录](replay/baseline-suzhou-museum.json) · [新版严格记录](replay/candidate-suzhou-museum.json) · [新版阶段对照](phase-replay/candidate-suzhou-museum.json)

**旧版严格产品回放**（1 次高德、2 次Search、1 次Fetch）

1. 读取高德地点 B020001285，返回苏州博物馆(本馆)、地址和空官网字段。
2. 搜索「苏州博物馆(本馆) 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，收到 5 项。
3. 搜索「苏州市 苏州博物馆(本馆) 门票 票价 优惠政策」，收到 5 项。
4. 读取 [th.trip.com](<https://th.trip.com/travel-guide/attraction/suzhou/suzhou-museum-82121?curr=THB&locale=th-TH&scene=DISTRICT>)，HTTP 200，正文 6505 个 UTF-16 码元。

旧版交到合成阶段的网页材料为 苏州博物馆预约爆满，游客可“租”老人免预约进馆？官方优待政策疑被钻空子（4 块）。

**新版严格产品回放**（2 次Search、1 次模型）

1. 搜索「苏州博物馆(本馆) 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，精确请求缺录制。
2. 搜索「苏州博物馆(本馆) 门票 票价 优惠政策 2026-11-18」，精确请求缺录制。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

**新版阶段对照**（2 次Search、1 次高德、1 次模型）

1. 搜索「苏州博物馆(本馆) 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，借用原平台搜索结果，收到 5 项。
2. 搜索「苏州博物馆(本馆) 门票 票价 优惠政策 2026-11-18」，借用原通用搜索结果，收到 5 项。
3. 读取高德地点 B020001285，返回苏州博物馆(本馆)、地址和空官网字段。
4. 写作或复核模型，精确请求缺录制，未产生新文本。

新版提交的网页材料为 0 篇。
写作输入的来源 ID 为 空。


### 小河历史文化街区

旧答只有高德地点材料，表示收费与否未明；新版按地址核对“小河直街历史文化街区”别称，从同程页提取“景区免费开放”，提交 1 行。同程页面同时写有预约提示，应保留来源属性；本次没有官方选日商品或实时库存证据。来源停留在平台页面，不能升级为官方强制预约规则。

[旧版严格记录](replay/baseline-xiaohe.json) · [新版严格记录](replay/candidate-xiaohe.json) · [新版阶段对照](phase-replay/candidate-xiaohe.json)

**旧版严格产品回放**（1 次高德、2 次Search、2 次Fetch、2 次模型）

1. 读取高德地点 B0FFFWQ8DS，返回小河历史文化街区、地址和空官网字段。
2. 搜索「小河历史文化街区 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，收到 5 项。
3. 读取 [touch.piao.qunar.com](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=3721245656>)，HTTP 200，正文 222 个 UTF-16 码元。
4. 读取 [touch.piao.qunar.com](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=1934840673>)，HTTP 200，正文 124 个 UTF-16 码元。
5. 搜索「杭州市 小河历史文化街区 门票 票价 优惠政策」，收到 5 项。
6. 模型调用，重放保存的模型响应（HTTP 200）。
7. 模型调用，重放保存的模型响应（HTTP 200）。

旧版交到合成阶段的网页材料为 0 篇。

**新版严格产品回放**（2 次Search、1 次模型）

1. 搜索「小河历史文化街区 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，精确请求缺录制。
2. 搜索「小河历史文化街区 杭州 门票 票价 优惠政策 2026-11-18」，精确请求缺录制。
3. 写作或复核模型，精确请求缺录制，未产生新文本。

**新版阶段对照**（2 次Search、1 次高德）

1. 搜索「小河历史文化街区 2026-11-18 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，借用原平台搜索结果，收到 5 项。
2. 搜索「小河历史文化街区 杭州 门票 票价 优惠政策 2026-11-18」，借用原通用搜索结果，收到 5 项。
3. 读取高德地点 B0FFFWQ8DS，返回小河历史文化街区、地址和空官网字段。

日历阶段触发，目标为 [www.ly.com](<https://www.ly.com/scenery/BookSceneryTicket_685852.html>)，状态为 reader_not_configured。此次没有执行真实浏览器选日。

新版提交的网页材料为 小河直街历史文化街区门票预订_小河直街历史文化街区门票价格_小河直街历史文化街区门票多少钱【同程旅行】（4 块）。
采用票价目录直接展示，没有再调用写作或审校模型。
