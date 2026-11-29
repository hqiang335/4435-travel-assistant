# 六景区历史网页逐条回放

把每份历史 Search 返回和 Fetch 正文分别送入两版产品解析函数，再合并同批证据。该诊断不发网络请求、不调用模型、不重新选日。支持票价线索的行数与指定日正确报价分别评价。corpus.json 保存字段级结果、拒绝理由、证据摘要及原文哈希。

## 上海迪士尼乐园

访问日 2026-11-18，按 2026-11-18 的业务时钟回放。共 10 条历史网页响应。

- 原记录请求 1 核对高德地点 B0KDJ78DYD。
- 原记录请求 2 搜索「上海迪士尼乐园 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，返回 5 项。
- 原记录请求 3 搜索「上海市 上海迪士尼乐园 门票 票价 优惠政策」，返回 5 项。

| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |
| --- | --- | ---: | ---: | --- | --- |
| 2 · 1 | [上海迪士尼度假区 - 上海迪士尼度假区](<https://touch.piao.qunar.com/touch/detail.htm?id=457472&cat=from_area%3Dmpshouye_hotcity#1>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 地址核对不符、来源不适合作价目依据 |
| 2 · 2 | [上海迪士尼度假区 - 上海迪士尼度假区](<https://touch.piao.qunar.com/touch/detail.htm?id=457472&cat=from_value%3DPOI-457472%26from_area%3Dts_topic%26dist_city%3D%E4%B8%8A%E6%B5%B7%26from_index%3D1#1>) | 0／0 | 0／0 | 价格附近未绑定所问地点 | 地点无法绑定、来源不适合作价目依据 |
| 2 · 3 | [上海迪士尼乐园 - 上海迪士尼乐园](<https://touch.piao.qunar.com/touch/detail.htm?id=457472&cat=from_value%3DPOI-457472%26from_area%3Dts_topic%26dist_city%3D%E9%95%BF%E6%98%A5%26from_index%3D1#1>) | 11／8 | 11／8 | 抽取后进入目录判断 | different_product、purchase_cutoff、缺少独立价格行 |
| 2 · 4 | [上海迪士尼乐园1日游+项目快速通（尊享卡）+随到随玩不集合【3项、6项、8项、13项快速卡不限时使用，包含门票】,一日游门票,去哪儿网门票 - 重置](<https://piao.qunar.com/daytrip/detail_3648535.html?productId=1144423759&st=a3clM0RsdWNhbm8rbDclMjZpZCUzRDgwNTQzMjUyJTI2dHlwZSUzRDElMjZpZHglM0QzMDIlMjZxdCUzRG51bGwlMjZhcGslM0QwJTI2c2MlM0RPTkVEQVlfVE9VUiUyNnVyJTNEJUU1JThDJTk3JUU0JUJBJUFDJTI2bHIlM0QlRTUlOEMlOTclRTQlQkElQUM%3D#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 2 · 5 | [上海迪士尼乐园 - 上海迪士尼乐园](<http://touch.piao.qunar.com/touch/detail_1174758904.html?st=a3clM0QlMjZpZCUzRDQ1NzQ3MiUyNnR5cGUlM0QwJTI2aWR4JTNENSUyNnF0JTNEZGVmYXVsdFR5cGUlMjZhcGslM0QzJTI2c2MlM0RUT1VDSCUyNmFidHJhY2UlM0Rid2QlNDAlRTYlOUMlQUMlRTUlOUMlQjAlMjZ1ciUzRCVFNCVCOCU4QSVFNiVCNSVCNyUyNmxyJTNEJUU0JUI4JThBJUU2JUI1JUI3JTI2ZnQlM0QlN0IlN0Q%3D#1>) | 12／8 | 9／5 | 抽取后进入目录判断 | different_product、purchase_cutoff、缺少独立价格行 |
| 3 · 1 | [上海迪士尼门票价格，有变化 - 上海迪士尼门票价格，有变化](<https://m.gmw.cn/2025-08/25/content_1304123471.htm#:~:text=475%E5%85%83%E8%87%B3799%E5%85%83%E4%BA%BA%E6%B0%91%E5%B8%81#1>) | 10／0 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 2 | [上海迪士尼将增加更多中间票价等级，现行基础票、最高票价格不变](<https://m.gmw.cn/toutiao/2025-08/25/content_1304123242.htm>) | 7／0 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 3 | [上海迪士尼宣布：10月中旬起，调整票价！增加更多中间等级→](<https://m.gmw.cn/toutiao/2025-08/25/content_1304123281.htm>) | 8／0 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 4 | [上海迪士尼乐园门票](<https://baike.baidu.com/item/%E4%B8%8A%E6%B5%B7%E8%BF%AA%E5%A3%AB%E5%B0%BC%E4%B9%90%E5%9B%AD%E9%97%A8%E7%A5%A8/68251391?bst=1792064754.8af1e1ac780d25de#1>) | 18／2 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 5 | [上海迪士尼优化票务结构，增更多中间票价等级-旅游-北方网](<http://travel.enorth.com.cn/system/2025/08/29/058681800.shtml>) | 8／0 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |

整批合并后的目录行数为原版 10 行，新版 8 行。

## 红山森林动物园

访问日 2026-11-18，按 2026-11-18 的业务时钟回放。共 10 条历史网页响应。

- 原记录请求 1 核对高德地点 B001905DFY。
- 原记录请求 2 搜索「红山森林动物园 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，返回 5 项。
- 原记录请求 3 搜索「南京市 红山森林动物园 门票 票价 优惠政策」，返回 5 项。

| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |
| --- | --- | ---: | ---: | --- | --- |
| 2 · 1 | [红山森林动物园 - 红山森林动物园](<https://touch.piao.qunar.com/touch/detail.htm?id=186897&cat=from_area%3Dmpshouye_hotdest_sight#1>) | 6／2 | 3／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 2 · 2 | [红山森林动物园 - 红山森林动物园](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_area=tl_hot_search&id=186897#1>) | 8／4 | 3／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 2 · 3 | [红山森林动物园门票成人票-08:30-12:29场【08:30-12:29场】](<https://touch.piao.qunar.com/touch/productdetail.htm?productId=700423676>) | 5／1 | 5／1 | 抽取后进入目录判断 | 缺少独立价格行 |
| 2 · 4 | [红山森林动物园 - 红山森林动物园](<https://touch.piao.qunar.com/touch/detail_404704522.html?st=a3clM0QlRTglODclQUElRTclODQlQjYlRTklQTMlOEUlRTUlODUlODklMjZpZCUzRDE4Njg5NyUyNnR5cGUlM0QwJTI2aWR4JTNEOSUyNnF0JTNEdGFnJTI2YXBrJTNEMyUyNnNjJTNEVE9VQ0glMjZhYnRyYWNlJTNEYndkJTQwJUU2JTlDJUFDJUU1JTlDJUIwJTI2dXIlM0QlRTUlQjglQjglRTUlQjclOUUlMjZsciUzRCVFNSVCOCVCOCVFNSVCNyU5RSUyNmZ0JTNEJTdCJTdE#1>) | 10／4 | 4／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 2 · 5 | [红山森林动物园 - 红山森林动物园](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_area%3dts_sku%26from_index%3d2%26from_value%3d%25E4%25BA%25B2%25E8%25BF%2591%25E5%25A4%25A7%25E8%2587%25AA%25E7%2584%25B6%26dist_city%3d%25E5%258D%2597%25E5%25B9%25B3&id=186897#1>) | 10／6 | 3／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 3 · 1 | [南京红山森林动物园将执行新票价！](<https://www.sohu.com/a/935701804_121455647?_trans_=060008_lym>) | 3／1 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 2 | [【携程攻略】携程旅游攻略,自助游,自驾游,出游,自由行攻略指南 - 相册](<http://m.ctrip.com/webapp/you/gspoi/sight/0/18090.html?seo=0#1>) | 4／1 | 4／1 | 抽取后进入目录判断 | 缺少独立价格行 |
| 3 · 3 | [新展区！新物种！新票价！南京市红山森林动物园10月18日上新](<https://m.ourjiangsu.com/news/2025/9/17/1417780995595051008.html>) | 6／1 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 4 | [南京紅山森林動物園動物園遊記 …"｜Trip.com 南京](<https://tw.trip.com/moments/detail/nanjing-9-128680476/>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 5 | [红山动物园调价前迎办卡高峰，市民争赶“80元年卡”末班车](<https://www.163.com/dy/article/KC372ONE053469KC.html?spss=adap_pc&referFrom=>) | 4／1 | 0／0 | 抽取后进入目录判断 | 发布者缺乏票务归属、来源不适合作价目依据 |

整批合并后的目录行数为原版 11 行，新版 2 行。

## 颐和园

访问日 2026-11-18，按 2026-11-18 的业务时钟回放。共 10 条历史网页响应。

- 原记录请求 1 核对高德地点 B000A7O1CU。
- 原记录请求 2 搜索「颐和园 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，返回 5 项。
- 原记录请求 3 搜索「北京市 颐和园 门票 票价 优惠政策」，返回 5 项。

| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |
| --- | --- | ---: | ---: | --- | --- |
| 2 · 1 | [北京颐和园／每处细节都彰显东方美学](<https://you.ctrip.com/travels/beijing1/4162310.html>) | 2／1 | 0／0 | 抽取后进入目录判断 | 游记或用户内容、来源不适合作价目依据 |
| 2 · 2 | [颐和园门票-去哪儿网门票预订 - 颐和园](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_value%3dPOI-456569%26from_area%3dts_topic%26dist_city%3d%25E5%258C%2597%25E4%25BA%25AC%26from_index%3d4&id=10204#1>) | 1／0 | 1／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 2 · 3 | [颐和园门票-去哪儿网门票预订 - 颐和园](<http://touch.piao.qunar.com/touch/detail_4268080051.html?st=a3clM0QlRTUlOEMlOTclRTQlQkElQUMlMjZpZCUzRDEwMjA0JTI2dHlwZSUzRDAlMjZpZHglM0Q1JTI2cXQlM0RyZWdpb24lMjZhcGslM0QzJTI2c2MlM0RUT1VDSCUyNnVyJTNEJUU2JUI1JUI3JUU1JTlDJUIwJTI2bHIlM0QlRTYlQjUlQjclRTUlOUMlQjAlMjZmdCUzRCU3QiU3RA%3D%3D#1>) | 1／0 | 1／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 2 · 4 | [颐和园门票-去哪儿网门票预订 - 颐和园](<http://touch.piao.qunar.com/touch/detail_4268080051.html?st=a3clM0QlRTUlOEMlOTclRTQlQkElQUMlMjZpZCUzRDEwMjA0JTI2dHlwZSUzRDAlMjZpZHglM0QxJTI2cXQlM0RyZWdpb24lMjZhcGslM0QzJTI2c2MlM0RUT1VDSCUyNmFidHJhY2UlM0Rid2QlNDAlRTUlQTQlOTYlRTUlOUMlQjAlMjZ1ciUzRCVFNyVCQyU4NSVFNyU5NCVCOCUyNmxyJTNEJUU3JUJDJTg1JUU3JTk0JUI4JTI2ZnQlM0QlN0IlN0Q%3D#1>) | 3／0 | 3／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 2 · 5 | [颐和园门票-去哪儿网门票预订 - 颐和园](<https://touch.piao.qunar.com/touch/detail_4268080051.html?st=a3clM0QlRTUlOEMlOTclRTQlQkElQUMlMjZpZCUzRDEwMjA0JTI2dHlwZSUzRDAlMjZpZHglM0QyJTI2cXQlM0RyZWdpb24lMjZhcGslM0QzJTI2c2MlM0RUT1VDSCUyNmFidHJhY2UlM0Rid2QlNDAlRTUlQTQlOTYlRTUlOUMlQjAlMjZ1ciUzRCVFNiVCNSVCNyVFNCVCOCU5QyVFNSU5QyVCMCVFNSU4QyVCQSUyNmxyJTNEJUU2JUI1JUI3JUU0JUI4JTlDJUU1JTlDJUIwJUU1JThDJUJBJTI2ZnQlM0QlN0IlN0Q%3D#1>) | 3／0 | 3／0 | 抽取后进入目录判断 | different_product、缺少独立价格行 |
| 3 · 1 | [盛夏遊園 萬物悠然｜Trip.com 北京](<https://tw.trip.com/moments/detail/beijing-1-148434028>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 2 | [2026德和園 ／ 北京景點指南與旅客實拍 ／ Trip Moments - 頤和園：旅遊者完整指南](<https://tw.trip.com/moments/poi-deheyuan-24331389/#3>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 3 | [颐和园官网](<https://summerpalace.net.cn/home.html>) | 34／5 | 2／0 | 抽取后进入目录判断 | different_product、来源不适合作价目依据 |
| 3 · 4 | [北京頤和園皇家園林遊覽全攻略 頤和園作為中國古代園林建築史上的瑰寶，是中國現存規模最大、保存最完整｜Trip.com 北京 - 北京頤和園皇家園林遊覽全攻略 頤和園作為中國古代園林建築史上的瑰寶，是中國現存規模最大、保存最完整](<https://tw.trip.com/moments/detail/beijing-1-150326177/#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 5 | [导览_颐和园官网_颐和园官网](<https://www.summerpalace.net.cn/visit.html>) | 32／5 | 0／0 | 抽取后进入目录判断 | different_product、来源不适合作价目依据 |

整批合并后的目录行数为原版 1 行，新版 0 行。

## 苏州博物馆(本馆)

访问日 2026-11-18，按 2026-11-18 的业务时钟回放。共 11 条历史网页响应。

- 原记录请求 1 核对高德地点 B020001285。
- 原记录请求 2 搜索「苏州博物馆(本馆) 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，返回 5 项。
- 原记录请求 3 搜索「苏州市 苏州博物馆(本馆) 门票 票价 优惠政策」，返回 5 项。
- 原记录请求 4 读取 https://th.trip.com/travel-guide/attraction/suzhou/suzhou-museum-82121?curr=THB&locale=th-TH&scene=DISTRICT，HTTP 200。

| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |
| --- | --- | ---: | ---: | --- | --- |
| 2 · 1 | [苏州博物馆【当天可买 90分钟人工讲解+无线耳麦】【含官方门票 + 专业人工讲解，免自行预约，省心入园，轻松开启文博之旅。】,一日游门票,去哪儿网门票 - 重置](<https://piao.qunar.com/daytrip/detail_4254729.html?productId=3125500005&st=a3clM0QlRTYlQjElOUYlRTglOEIlOEYlMjZpZCUzRDg4MjI5ODQ2JTI2dHlwZSUzRDElMjZpZHglM0Q0NTclMjZxdCUzRG51bGwlMjZhcGslM0QwJTI2c2MlM0RPTkVEQVlfVE9VUiUyNnVyJTNEJUU2JUIxJTlGJUU4JThCJThGJTI2bHIlM0QlRTYlQjElOUYlRTglOEIlOEY%3D&from=mpldaytrip_guoneihot#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 2 · 2 | [苏州博物馆【当天可买 80分钟人工讲解+无线耳麦】【含官方门票 + 专业人工讲解，免自行预约，省心入园，轻松开启文博之旅。】,一日游门票,去哪儿网门票](<https://piao.qunar.com/daytrip/detail_4278561.html?productId=124555976&st=a3clM0QlRTYlQjElOUYlRTglOEIlOEYlMjZpZCUzRDg4NjA4MDAzJTI2dHlwZSUzRDElMjZpZHglM0Q4MTIlMjZxdCUzRG51bGwlMjZhcGslM0QwJTI2c2MlM0RPTkVEQVlfVE9VUiUyNnVyJTNEJUU2JUIxJTlGJUU4JThCJThGJTI2bHIlM0QlRTYlQjElOUYlRTglOEIlOEY%3D&from=mpldaytrip_guoneihot>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 2 · 3 | [苏州博物馆一日游【当天可买-含入馆参观+1.5H人文讲解】【1.5小时深度讲解，平常15人精品小团（大型节假日20人左右），赠蓝牙耳麦，】,一日游门票,去哪儿网门票 - 重置](<https://piao.qunar.com/daytrip/detail_3599547.html?productId=1316223311&st=a3clM0RiaW4rMDIwMDk5JTI2aWQlM0Q4MDQ1MDI3OSUyNnR5cGUlM0QxJTI2aWR4JTNEMjYzJTI2cXQlM0RudWxsJTI2YXBrJTNEMCUyNnNjJTNET05FREFZX1RPVVIlMjZ1ciUzRCVFNSU4QyU5NyVFNCVCQSVBQyUyNmxyJTNEJUU1JThDJTk3JUU0JUJBJUFD#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 2 · 4 | [苏州博物馆【放心出游+无线耳麦+ 90分钟人工讲解】【专业人工讲解，免自行预约，省心入园，轻松开启文博之旅。】,一日游门票,去哪儿网门票 - 重置](<https://piao.qunar.com/daytrip/detail_4380258.html?productId=304139334&st=a3clM0RudHQrJUU1JTg1JTg5KyVFNiU5MiVBNCVFNSU4RSVCQiVFNSVCNyVBNSVFNCVCQSU4QiUyNmlkJTNEODkxMTQ2NDglMjZ0eXBlJTNEMSUyNmlkeCUzRDE2JTI2cXQlM0RudWxsJTI2YXBrJTNEMCUyNnNjJTNET05FREFZX1RPVVIlMjZ1ciUzRCVFOCU4QiU4RiVFNSVCNyU5RSUyNmxyJTNEJUU4JThCJThGJUU1JUI3JTlF#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 2 · 5 | [苏州博物馆精品小团/包团【90分钟人工讲解+无线耳麦【90分钟深度讲解，平常15人精品小团，，赠无线耳麦，】,一日游门票,去哪儿网门票 - 重置](<https://piao.qunar.com/daytrip/detail_3599547.html?productId=4203426626&st=a3clM0Rqd2NjYWQrJUU0JUI4JUFEJUU1JUJGJTgzKyVFNiU5NCVCRSVFNyU4OSVBOSVFNyVCNyU5QSUyNmlkJTNEODA0NTAyNzElMjZ0eXBlJTNEMSUyNmlkeCUzRDEzNjglMjZxdCUzRG51bGwlMjZhcGslM0QwJTI2c2MlM0RPTkVEQVlfVE9VUiUyNnVyJTNEJUU1JThDJTk3JUU0JUJBJUFDJTI2bHIlM0QlRTUlOEMlOTclRTQlQkElQUM%3D#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 3 · 1 | [イオ・ミン・ペイの集大成：蘇州博物館 ／ Trip.com 蘇州 - 📍住所:姑蘇区東北街204号、拙政園のすぐ隣](<https://jp.trip.com/moments/detail/suzhou-11-152042479/#1>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 2 | [预约爆满！游客花168元可“租”老人免预约进馆？苏州博物馆紧急公告](<https://mp.weixin.qq.com/s?__biz=MTIzNDg3NzY2MA==&mid=2653953841&idx=5&sn=b21647de866b50ac1405d6aababc441d&poc_token=HE4y82qjBj9AkXB9mJsv-bXSfqHwEjKtIoSmitTq>) | 0／0 | 0／0 | 价格附近未绑定所问地点 | 代抢、倒卖或相关报道、来源不适合作价目依据 |
| 3 · 3 | [预约爆满！游客花168元可“租”老人免预约进馆？博物馆紧急公告](<http://mp.weixin.qq.com/s?__biz=ODUzMjkwMzYx&mid=2655207199&idx=1&sn=859f89f80b9a8a071a64c215712c634f>) | 0／0 | 0／0 | 价格附近未绑定所问地点 | 代抢、倒卖或相关报道、来源不适合作价目依据 |
| 3 · 4 | [พิพิธภัณฑ์ซูโจว - จองตั๋ว, เวลาเปิด-ปิด, รีวิว & รูปภาพ 2026 ／ Trip.com - ภาพรวมจองใกล้เคียงรีวิวลุ้นรับรางวัลรายละเอียดแนะนำ](<https://th.trip.com/travel-guide/attraction/suzhou/suzhou-museum-82121?curr=THB&locale=th-TH&scene=DISTRICT#1>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 地址核对不符、来源不适合作价目依据 |
| 3 · 5 | [苏州博物馆预约爆满，游客可“租”老人免预约进馆？官方优待政策疑被钻空子](<https://k.sina.cn/article_5328858693_13d9fee4502002c6cs.html?from=news&subch=onews>) | 4／3 | 0／0 | 抽取后进入目录判断 | 代抢、倒卖或相关报道、来源不适合作价目依据 |
| 4 | [พิพิธภัณฑ์ซูโจว - จองตั๋ว, เวลาเปิด-ปิด, รีวิว & รูปภาพ 2026 ／ Trip.com - ภาพรวมจองใกล้เคียงรีวิวลุ้นรับรางวัลรายละเอียดแนะนำ](<https://th.trip.com/travel-guide/attraction/suzhou/suzhou-museum-82121?curr=THB&locale=th-TH&scene=DISTRICT>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 地址核对不符、来源不适合作价目依据 |

整批合并后的目录行数为原版 3 行，新版 0 行。

## 小河历史文化街区

访问日 2026-11-18，按 2026-11-18 的业务时钟回放。共 12 条历史网页响应。

- 原记录请求 1 核对高德地点 B0FFFWQ8DS。
- 原记录请求 2 搜索「小河历史文化街区 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，返回 5 项。
- 原记录请求 3 读取 https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=1934840673，HTTP 200。
- 原记录请求 4 读取 https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=3721245656，HTTP 200。
- 原记录请求 5 搜索「杭州市 小河历史文化街区 门票 票价 优惠政策」，返回 5 项。

| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |
| --- | --- | ---: | ---: | --- | --- |
| 2 · 1 | [详情介绍](<http://touch.piao.qunar.com/touch/sight/introduction.htm?sightId=467834>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 地点无法绑定、来源不适合作价目依据 |
| 2 · 2 | [用户评价](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=3721245656>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 游记或用户内容、来源不适合作价目依据 |
| 2 · 3 | [用户评价](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=1934840673>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 游记或用户内容、来源不适合作价目依据 |
| 2 · 4 | [用户评价](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?sightId=2732&pageSize=10&pageNum=1&fromType=SIGHT>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 游记或用户内容、来源不适合作价目依据 |
| 2 · 5 | [用户评价](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=5637>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 游记或用户内容、来源不适合作价目依据 |
| 3 | [用户评价](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=1934840673>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 游记或用户内容、来源不适合作价目依据 |
| 4 | [用户评价](<https://touch.piao.qunar.com/touch/getCommentsAndTravelTips.htm?fromType=SIGHT&pageNum=1&pageSize=10&sightId=3721245656>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 游记或用户内容、来源不适合作价目依据 |
| 5 · 1 | [慢遊杭州小河直街，邂逅本地獨有的人間煙火｜Trip.com 杭州](<https://tw.trip.com/moments/detail/hangzhou-14-148976010/>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 5 · 2 | [杭州の小河直街をゆったり散策し、地元ならではの人情味あふれる風景に出会う ／ Trip.com 杭州](<https://jp.trip.com/moments/detail/hangzhou-14-148976010/>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 5 · 3 | [小河直街历史文化街区门票预订_小河直街历史文化街区门票价格_小河直街历史文化街区门票多少钱【同程旅行】](<https://www.ly.com/scenery/BookSceneryTicket_685852.html?spm=8.71820098.746.1>) | 0／0 | 4／1 | 标题及正文开头未含地点全名 | 商品或金额无法作为本题报价 |
| 5 · 4 | [2026 小河直街歷史文化街區詳盡攻略推薦／ Trip Moments](<https://tw.trip.com/moments/theme/poi-xiaohe-street-historical-block-10519964-comprehensive-guides-993136/#7>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 5 · 5 | [实测杭州小河直街｜免费全天开放的运河老街怎么玩？住宿路线避坑一篇讲透](<https://www.zhunaqu.com/hangzhou/article/18074>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 发布者缺乏票务归属、来源不适合作价目依据 |

整批合并后的目录行数为原版 0 行，新版 1 行。

## 广州长隆旅游度假区

访问日 2026-11-26，按 2026-11-25 的业务时钟回放。共 13 条历史网页响应。

- 原记录请求 1 核对高德地点 B0FFFYPEE9。
- 原记录请求 2 搜索「广州长隆旅游度假区 门票 site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com」，返回 5 项。
- 原记录请求 3 搜索「广州市 广州长隆旅游度假区 门票 票价 优惠政策」，返回 5 项。
- 原记录请求 4 读取 https://www.wingontravel.com/discovery/scenic-xintian-21817/scenic-hezhou-4146/scenic-fuchuan-21878/scenic-guangzhou-chimelong-tourist-resort-10559608，HTTP 200。
- 原记录请求 5 读取 https://www.chimelongresort.com/hk/zh-hk/booking-aggregation?resort=GZ&category=PARK，HTTP 404。
- 原记录请求 6 读取 https://www.chimelongresort.com/global/zh-cn/booking-aggregation?category=PARK&resort=GZ，HTTP 200。

| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |
| --- | --- | ---: | ---: | --- | --- |
| 2 · 1 | [广州长隆度假区 - 广州长隆度假区](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_area%3dts_type_nav%26from_index%3d6%26from_value%3d%25E6%25BC%2582%25E6%25B5%2581%26dist_city%3d%25E4%25B8%25AD%25E9%259D%259E&id=13628>) | 0／0 | 10／9 | 标题及正文开头未含地点全名 | different_product、适用日期不符、缺少独立价格行 |
| 2 · 2 | [长隆水上乐园 - 长隆水上乐园](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_area%3dts_sku%26from_index%3d0%26from_value%3d%25E7%25A7%2598%25E5%25A2%2583%25E5%25B9%25BF%25E8%25A5%25BF%26dist_city%3d%25E6%259F%25B3%25E5%25B7%259E&id=13212>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 地点无法绑定、来源不适合作价目依据 |
| 2 · 3 | [【官方酒店／2/3日票】香江酒店广州长隆度假区长隆野生动物世界/长隆欢乐世界/长隆水上乐园广州长隆国际大马戏,一日游门票,去哪儿网门票 - 重置](<https://piao.qunar.com/daytrip/detail_3540162.html?productId=2707310695&st=a3clM0Rqd2NjYWQrJUU0JUI4JUFEJUU1JUJGJTgzKyVFNiU5NCVCRSVFNyU4OSVBOSVFNyVCNyU5QSUyNmlkJTNEODg0NDAyMDQlMjZ0eXBlJTNEMSUyNmlkeCUzRDEzNTMlMjZxdCUzRG51bGwlMjZhcGslM0QwJTI2c2MlM0RPTkVEQVlfVE9VUiUyNnVyJTNEJUU1JThDJTk3JUU0JUJBJUFDJTI2bHIlM0QlRTUlOEMlOTclRTQlQkElQUM%3D>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | different_product、来源不适合作价目依据 |
| 2 · 4 | [广州长隆度假区 - 广州长隆度假区](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_area%3dts_sku%26from_index%3d2%26from_value%3d%25E8%25B4%25B5%25E9%2598%25B3%25E6%25B3%25A1%25E6%25B1%25A4%25E4%25B9%258B%25E5%259C%25B0%26dist_city%3d%25E8%25B4%25B5%25E9%2598%25B3&id=13628>) | 0／0 | 20／12 | 标题及正文开头未含地点全名 | different_product、适用日期不符、缺少独立价格行 |
| 2 · 5 | [广州长隆度假区 - 广州长隆度假区](<https://touch.piao.qunar.com/touch/detail.htm?cat=from_area%3dt_yzzr_poi%26dist_city%3d%25E6%25B8%2585%25E8%25BF%259C&id=13628>) | 0／0 | 26／12 | 标题及正文开头未含地点全名 | missing_product_entity、different_product、duplicate_block、缺少独立价格行 |
| 3 · 1 | [2026廣州長隆國際大馬戲 ／ 廣州指南與旅客實拍 ／ Trip Moments - 廣州長隆親子遊全攻略](<https://tw.trip.com/moments/poi-chimelong-international-circus-10759002/>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 2 | [2026長隆歡樂世界 ／ 廣州景點指南與旅客實拍 ／ Trip Moments - 4](<https://tw.trip.com/moments/poi-chimelong-paradise-10558935?curr=INR&locale=zh-TW>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | 游记或用户内容、来源不适合作价目依据 |
| 3 · 3 | [長隆預訂 ／ 樂園門票、酒店、餐飲及演藝](<https://www.chimelongresort.com/hk/zh-hk/booking-aggregation?resort=GZ&category=PARK>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 4 | [【廣州長隆度假區參觀攻略2026】門票優惠、開放時間及交通地址一覽 - 永安旅遊 - 5 / -2](<https://www.wingontravel.com/discovery/scenic-xintian-21817/scenic-hezhou-4146/scenic-fuchuan-21878/scenic-guangzhou-chimelong-tourist-resort-10559608>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 3 · 5 | [开启你的长隆之旅](<https://www.chimelongresort.com/global/zh-cn/booking-aggregation?category=PARK&resort=GZ>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 4 | [【廣州長隆度假區參觀攻略2026】門票優惠、開放時間及交通地址一覽 - 永安旅遊 - 5 / -2](<https://www.wingontravel.com/discovery/scenic-xintian-21817/scenic-hezhou-4146/scenic-fuchuan-21878/scenic-guangzhou-chimelong-tourist-resort-10559608>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 发布者缺乏票务归属、来源不适合作价目依据 |
| 5 | [读取结果](<https://www.chimelongresort.com/hk/zh-hk/booking-aggregation?resort=GZ&category=PARK>) | 0／0 | 0／0 | 空正文、受限页面、用户内容或非相关商品标题 | empty_body、来源不适合作价目依据 |
| 6 | [开启你的长隆之旅](<https://www.chimelongresort.com/global/zh-cn/booking-aggregation?category=PARK&resort=GZ>) | 0／0 | 0／0 | 标题及正文开头未含地点全名 | 发布者缺乏票务归属、来源不适合作价目依据 |

整批合并后的目录行数为原版 0 行，新版 25 行。
