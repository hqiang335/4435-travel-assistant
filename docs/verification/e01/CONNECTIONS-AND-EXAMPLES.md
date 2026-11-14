# E01：飞猪连接方式解释与实际返回例子

记录日期：2026-11-14。复用11月13日已完成的查询；本轮没有为展示样例重复请求。下面的JSON均是已保存字段的投影，不是完整原始响应；未保存的长文本只给概述。

## MCP、Bearer、CLI与Node分别是什么

MCP是客户端与工具服务之间的通信协议，定义调用哪个工具、传什么参数和怎样接收结果。Bearer是HTTP认证头的一种写法：`Authorization: Bearer <Key>`，不是另一种旅游业务或独立服务。

CLI是命令行客户端，Node.js是运行该客户端的环境。“官方CLI”和此前所说的“Node CLI”是同一个 `@fly-ai/flyai-cli@1.0.16` 工具。它将命令行参数转成MCP请求，再把响应输出为JSON。Skill是给Agent读取的工具选择、参数及展示说明；它通过CLI使用远程服务，不代表本地安装了一个能独立规划的模型。

实际成功的路径是：本机Python核验脚本启动Node运行官方CLI，CLI携带本机配置的正式Key调用飞猪远程MCP，再输出JSON。官方CLI内部也使用Bearer，并附带签名和客户端上下文。

另一路是助手写的简化诊断请求：直接POST到同一MCP地址，只附Bearer及必要HTTP头。它不是官方保证的、与CLI等效的第二种接法；两次401说明这个简化方法未通过，不能推导为飞猪不能接或Key无效。

## 为什么401

401是这次HTTP请求没有通过身份校验。服务返回 `Authorization verification failed, please try again later`。同一Key经官方CLI成功，证明Key在该客户端路径中可用。

本轮静态复查固定发布包，确认CLI除了Bearer，还构造 `x-flyai-sign-ver`、`x-flyai-sign-alg`、`x-flyai-ts`、`x-flyai-nonce`、`x-flyai-sign`，并带 `x-ff-ctx` 和 `x-ttid`。这是两个请求的已知差别。没有逐项剥离对照，因此不能声称缺少某一个头就是唯一原因；也没有成功完成通用MCP客户端的工具发现/协议协商。只保留“简化直连失败、官方客户端成功”结论，不提取或移植客户端内置签名材料。

这里的401与手机消费者登录是两回事：前者是项目后端请求飞猪数据服务；后者是用户打开淘宝/飞猪页面时的平台账号状态。我们的开发者Key不会让所有游客的浏览器自动登录淘宝。

## 为什么还不能叫线上接通

目前成功运行CLI的是开发者Mac。项目在线后端采用Cloudflare Worker，它能发HTTP请求，但其运行环境不是能任意启动Node程序的完整操作系统；`child_process`不提供实际创建子进程能力。不能把本机的命令直接放进Worker API里运行。

后续可验证：让可运行Node的服务包装官方CLI，再供现有后端调用；或采用未来真正验证成功且受支持的直接服务端接法。现阶段只是接入路径需要适配，不是要求用户换Key，也不意味着必须更换整个网站。

## 实测返回例子

以下价格均为11月13日对11月21日出行/入住的历史查询返回，不是当前报价或库存保证。字段投影另见 `flyai-response-examples.json`，完整结构元数据见 `flyai-comparison-results.json`。

### 1. 景点：成都 / 四川博物院

```json
{"status":0,"message":"success","data":{"itemList":[{"id":"1132","name":"四川博物院","freePoiStatus":"FREE","poiLevel":null,"ticketInfo":null}]}}
```

另实际返回address、description、mainPic、latitude、longitude、category及jumpUrl。简介是供应商文本，开放/预约以馆方事实优先；FREE不等于已预约，ticketInfo为空不等于所有项目免费。这个样本没有评分和原始评论字段。

### 2. 酒店：成都 / 天府广场 / 11月21–22日 / 上限500元

实际共11项，前三项字段摘录：

```json
[
  {"shId":"53863305","name":"维也纳酒店(太古里春熙路步行街店)","price":"¥194"},
  {"shId":"63993150","name":"锦舍酒店(春熙路太古里店)","price":"¥153"},
  {"shId":"88126196","name":"朵兰达S酒店（成都春熙路天府广场店）","price":"¥275"}
]
```

另有地址、图片、坐标、详情链接、星级等字段；第一条rate为空。没有通过所有酒店日期/距离筛选的逐条复验，不将这一查询当作每条都满足所有约束的证据。

### 3. 火车：成都→乐山 / 11月21日 / 二等座

实际10项，前三条价格字段为：

```json
[{"price":"27.00"},{"price":"27.00"},{"price":"30.00"}]
```

每条还返回journeys、分段segments、totalDuration与jumpUrl；本轮留存的是这些字段结构，没有保存完整车次/时刻原文，不能补造具体车次。接口结果不证明锁座、支付或最终可售。

### 4–5. 自然语言规划：全天与半天

两次均返回 `status=0/message=success/data:string`。全天输入09:00–18:00、博物院/人民公园/草堂；改为14:00–18:00、必须博物院、不去草堂、只再选一个地点，半天建议随之改为博物院+浣花溪。这是已观察文本的概述，不是供应商逐字原文。它能提供时间安排和来源链接等建议，但不提供已经提交到本项目的Trip修改，也不证明每个交通估计、开放时段和主观推荐都正确。

### 6. 不存在的景点

```json
{"status":0,"message":"empty","data":null,"systemMessage":null}
```

业务码0也可能没有结果，必须另判data与message。

### 7. 餐厅关键词：蜀大侠总府路全国总店

请求返回10项，前三条却是：

```json
[
  {"pk":"hotel_86300020","title":"麗枫酒店（成都会展中心张家寺地铁站店）","price":"268"},
  {"pk":"hotel_52994070","title":"维也纳国际酒店·成都环球中心新会展店","price":"231"},
  {"pk":"hotel_72454191","title":"丽怡酒店(成都会展中心中和地铁站店)","price":"241"}
]
```

因此餐厅覆盖不通过。keyword-search是旅游商品搜索，不能按餐厅名称输入就当作餐厅资料API。机票与两类万豪命令只读过能力目录，没有实测，不列通过；上述接口也未提供可用的原始游客评论。

## 手机反馈的补充结论

用户于11月14日反馈七张iPhone/iOS界面截图，并说明使用Chrome复制打开。高德博物院、点评总府路店的网页身份可见，用户报告按页面引导再点击能打开App。飞猪两链接在Chrome要登录并进入淘宝链路；用户报告在微信环境点击能打开飞猪小程序。记录为当前设备有条件可用，不承诺匿名可读、一步直达飞猪App，或所有手机表现相同。

定位弹窗是目标站点申请位置，淘宝粘贴弹窗是淘宝申请读取剪贴板；它们均不等于旅行助手本身申请权限。截图中出现平台评分、评价入口和收费导览商品，也不代表API返回了评论，或免费博物馆的基础门票收费。

详见 `mobile-device-results.json`。当前不要求用户继续注册或重复测试；Android/未安装与产品按钮接入后返回状态保留，留待后续验收。

## 来源

- [飞猪官方快速开始](https://flyai.open.fliggy.com/docs/quickstart)、[官方Skill](https://github.com/alibaba-flyai/flyai-skill/blob/main/skills/flyai/SKILL.md)、[官方README工作流程](https://github.com/alibaba-flyai/flyai-skill#how-it-works)。页面命令示例与固定CLI版本有差异，执行以已核实CLI参数为准。
- [Cloudflare Node兼容性](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)、[兼容开关的child_process占位说明](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)。
- 固定CLI文件SHA-1 `65fdf6c4e1121d84ebbe8598d7eb8064081f8a57`；原始探针及静态复查只记录公开头名称与行为，没有保存Token、签名值或用户身份。
