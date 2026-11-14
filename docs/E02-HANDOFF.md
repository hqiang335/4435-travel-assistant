# E02：地点详情、真实工具问答与平台入口

2026-11-14。分支 `codex/e02-place-assistant`，继承E01证据提交；main仍为 `f02c60e`，PR #44已重新核对open/未合并，未复用其候选实现。当前成果为本机候选，不等同已合入或发布，原有未跟踪文件保留。

## 现在能做什么

地图、行程或搜索结果继续打开同一详情。沿原有照片、地址、评分/开放字段新增电话、参考消费、来源明确的简介、官方须知与缺项、评分量表、平台具体页和高德App/网页入口。代表性地点是四川博物院和蜀大侠总府路店；其他地点缺官方资料时明确未知，不把两处样本当全城资料库。

预制问题按景点/餐厅类型区分。访问日期从当前活动/日期带入、可更改；连续追问保持在同一地点和日期。对话仅在当前页面会话内，切换地点/日期隔离，刷新不保留，不写行程、分享或Service Worker。模型错误/限额时已有回答和计划保留，可重试；外链在新页打开，原详情仍在。

真实评论仍未接通，页面如实说明并提供平台入口，不能算此项通过或整个E02全部完成。官方价格/停留、餐厅订位等没有证据的字段不填假数据；模型可给明确标注的一般建议。

## 编排与工具

采用官方AI SDK `ToolLoopAgent`（ai 7.0.172，openai-compatible 3.0.92），保留现有Vinext/Worker与原生JS界面，没有另建Agent应用框架。

E02只有一个逻辑角色 `place_assistant`，实际执行模型→工具→结果→回答。第一步强制核对当前地点，然后模型按问题选择工具；最多4步模型生成、6次工具执行、每步1100输出Token，禁用推理模式，SDK重试为0，总超时55秒。每轮复用一次高德详情查询。返回实际工具轨迹、来源、请求/返回模型名、用量和耗时。

- `get_place_details`：模型发起，后端复用高德工具；城市/ID由服务端绑定，不能由模型替换。取得地址、电话、评分、开放资料、参考消费及缺项。
- `get_official_place_facts`：读取E01人工核验目录及来源/核验日期，**不是实时抓取或全网搜索**。卡片和模型复用同一目录，目前两处代表性地点；未覆盖就明确未知。
- `get_place_open_options`：给已核验的具体平台页、官方入口和地图后备，不猜平台ID、不代订位。

E03才增加推荐/规划角色委派、候选差异、用户确认、独立校验和写回。现有 `resolve_places` 与路线API供E03继续封装，尚未作为本轮问答工具开放。E02没有Trip写入、购买、预约或自授确认工具，不能用文字宣称改好。

飞猪/美团未进入默认问答链。高德与官方目录已能支撑当前地点问答；酒店按H01–H06在E04实施，飞猪仍只是候选源。只有采用其候选时才需验证可部署适配，不为简单问答强制部署Node CLI或调用两家顾问。

## 模型与实测对照

默认直连DeepSeek `deepseek-flash`，服务端读 `DEEPSEEK_API_KEY`，已真实通过工具链。`DEEPSEEK_MODEL=deepseek-v4-pro`可在服务端切换；浏览器不能选择模型或提交工具结果。普通用户无需Key。

同一Key、同一提示/预算、相同两份真实高德快照，Flash/Pro各5题：预约准备、导览连续追问、餐厅人均/订位、价格/停留缺项、诱导声称改行程。10例均完成接口/工具循环，**不等于语义全部正确**。Flash中位3.323秒、总19411 Token、15次模型请求；Pro中位5.716秒、总17556 Token、14次请求。顺序执行且有缓存，题目少，不用于一般性能排名或E08正式评测。

人工检查发现Flash个别来源ID拼写不正确，Pro对修改请求补了“时间上当然可行”，未查交通/预约/访问日条件。已收紧提示、移除并记录未知来源ID，界面只将核实来源变成链接；对修改请求两模型各补验一例，均明确计划未改，未再断言当然可行。初轮Pro提到免费志愿讲解时工具未明确该字段；该事实已在E01官方目录核验，现补齐目录，不把模型补充当作核验过程。

暂用较快Flash作交互基线，Pro作质量对照，没有证据证明Pro在5题上整体更好。跨厂商候选 `qwen3.7-plus` 的适配和同题脚本已保留；需要普通模型API `QWEN_API_KEY`，不是编程订阅。当前未配置、未实测，不宣称效果更好或作为E02前置。

公开定价核对于2026-11-14：DeepSeek非高峰每百万Token，Flash输入未命中缓存$0.15/命中$0.003、输出$0.60；Pro分别$0.66/$0.022/$1.98，高峰另计。按账号/请求用量计费，本记录不是账单或课程独享额度保证。[模型与价格](https://api-docs.deepseek.com/quick_start/pricing/)、[DeepSeek工具调用](https://api-docs.deepseek.com/guides/tool_calls/)、[通义选型](https://www.alibabacloud.com/help/en/model-studio/text-generation-model)、[通义工具调用](https://www.alibabacloud.com/help/en/model-studio/qwen-function-calling)。

## 接口与运行

`POST /api/places/ask` 只收 `city/provider_id/visit_date/question/history`，历史最多6条且只准user/assistant。不收模型、系统提示、工具结果或行程。问题最多1000字符，请求体12KB，同源检查、每个Worker实例/IP限8次/分；这不是全局支出上限，公开部署仍需托管/账号预算控制。

凭据只在本机 `.env.local` 或托管服务端，例子见 `.env.example`，没有上传/发布Key。API、第三方资料及对话不进入PWA缓存，提供方原始错误不返回浏览器。生产Worker路由已打包，实际云端调用/密钥配置未验。

```sh
node scripts/preview-local.mjs --port 4193
node scripts/compare-e02-models.mjs
node scripts/compare-e02-models.mjs --live
node scripts/compare-e02-models.mjs --live --cases no_trip_mutation --output model-safety-deepseek.json
node scripts/compare-e02-models.mjs --provider qwen
```

对比脚本默认零请求；`--live`默认2次真实高德快照，再对每个指定模型5题各最多4步，最多3个模型。原始高德快照只在内存，不保存Key；报告是公开固定样本的生成回答。

## 验证与剩余

- 74项单元/受控接口检查通过，包括SDK真实工具循环、参数/城市绑定、伪造工具参数、限额、错误脱敏、循环终止及来源过滤。TypeScript通过；修正了QA副本误入检查、可选托管字段推断问题，未改QA原文件。
- 生产构建通过，包含新增Worker问答路由，没有因此发布。
- E02受控浏览器6组、真实高德/DeepSeek浏览器5组流程通过：预制问题和追问、日期/地点隔离、来源/电话/平台页、失败重试、320/390/430/1280px弹窗滚动、原计划不变。桌面Chrome模拟手机不是新界面真机验收。
- 既有手机完整流程回归通过，编辑/路线/固定项、原计划/记账、只读分享等保持；原E01真机外跳可复用，新详情和键盘/返回仍需真机复查。
- 未完成：页面内真实评论、其他地点官方事实、云端链路、三角色协作/正式改行程、酒店筛选比价、跨厂商实测。

证据在 `docs/verification/e02/`：`model-comparison-deepseek.json`、`model-safety-deepseek.json`、`controlled-browser-results.json`、`live-browser-results.json`。本机截图在忽略目录 `qa/e02/`；缺项未计完成，他人PR未合并。
