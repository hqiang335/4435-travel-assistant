# 供应商原始资料与回答对照

`scripts/verify-supplier-integration.mjs` 对应 OpenSpec `supplier-first-integration` 的任务 3.1。它复用正式适配器与共享回答函数，不另写一套推荐模型提示词。默认不发网络请求、不读取凭据文件；下列带 `--live` 的命令才实际消耗接口或模型额度。

## 固定案例与分组

| 案例 ID | 核心检查 |
| --- | --- |
| city_restaurants | 成都全城餐厅，无中心点；直接给推荐与选择理由 |
| city_constraints | 全城人均不超过150元、不吃内脏、不太辣；未知人均不判符合硬预算 |
| kuanzhai_guide | 宽窄巷子看点、体验、顺序和实用提醒 |
| qingyang_compound | 青羊宫看点、预约办理和游玩时长；某项未知不覆盖其他内容 |
| damiao_dishes | 大妙火锅宽窄店，四人微辣；区分分店菜单、品牌菜与平台建议 |
| restaurant_type_regression | 蜀大侠总府路店，防止酒店商品被当餐厅；分别看语义与商品工具 |

访问日默认固定为2026-11-21，可显式传 `--visit-date YYYY-MM-DD`；不要将历史价格或政策用于新日期而不重查。R0基础；R1基础加Search；R2美团；R3飞猪；R4两家；R5两家加按缺口Search。各组使用同一writer和配置，基础资料冻结；R1是新编排中的原有来源组，不是旧应用的原始执行基线。

## 运行方式

在项目根目录执行。不要将凭据放在命令行参数或输出中。

```sh
node scripts/verify-supplier-integration.mjs
```

先检查计划。带 `--collect --live` 时，先调用共享基础资料采集函数，然后每题每家语义工具只查询一次。两道景区题另查飞猪景点工具，历史错类型题另查商品工具；六题全组最多15次供应商适配调用，后续组别复用真实返回。R1/R5使用共享补充函数分别判断缺口，供应商失败与空结果仍保留。

```sh
node scripts/verify-supplier-integration.mjs --collect --live --env-file .env.local --output first-capture
```

正式后端已配置鉴权探针时，增加 `--backend-url`。脚本从环境读取 `SUPPLIER_PROBE_TOKEN`，只在鉴权头发送；URL仅支持HTTPS或本机HTTP，不跟随重定向。正式后端按自己的配置查询两家，脚本保存其 `live_hosted_supplier` 标记和返回。基础资料采集和后续writer仍在本地执行，所以这只证明托管供应商路径，不代替正式聊天验收。

```sh
node scripts/verify-supplier-integration.mjs --collect --live --backend-url https://YOUR_EXISTING_APP_HOST --env-file .env.local --output hosted-capture
```

原始返回保存在 `first-capture/snapshots.json` 中，路径相对本目录。文件保留任务、原始返回、标准化结果、资料时间、工具事件、Search补充理由和可见请求。密钥、鉴权头和敏感查询参数会脱敏；全文内容不以答案篇幅要求裁剪。

第二步冻结这些资料，运行共享writer。此处 `--live` 会**新发模型请求**；供应商和高德不会重复查询。R1/R5若预采集尚无补查理由，而首轮writer提出 `needs_research`，则按正式模块同样的策略补Search一次并在取得资料后重写。其他组关闭Search。新增补查单独保存在 `followup_search`，不能标成纯回放。

```sh
node scripts/verify-supplier-integration.mjs --compare --live --replay docs/verification/supplier-integration/first-capture/snapshots.json --env-file .env.local --output first-comparison
```

可通过 `--cases city_restaurants,qingyang_compound`、`--groups R1,R2,R3,R4,R5` 缩小范围。采集时未保存的来源组会记为 `not_run_missing_capture`，不会暗中补齐缺失的供应商快照。`--timeout-ms` 控制单次任务预算，默认180000毫秒，最多300000毫秒；超时不是供应商内容无价值的结论。进度逐阶段打印，原始快照和回答按阶段落盘。

`comparison.json` 保留每组 `raw_evidence → agent_input → actual_writer_inputs → output`；发生补查时还保留首轮输入和答案。`comparison.md` 便于人工逐题阅读。`actual_writer_inputs` 是共享writer通过回调提供的真实请求上下文，不含鉴权头。`same_writer_configuration` 比较模型、参数和system指令，不能代表回答质量通过。

## 证据边界

- `live`：本轮真实采集；`real_response_replay`：后续组别复用真实快照；`real_response_replay_with_live_search`：真实快照加本轮writer提出的补查；`synthetic_test`：仅限focused tests。CLI拒绝把模拟快照拿来标为真实对照。
- 默认在本地运行服务端模块；只有明确传 `--backend-url` 且收到正确探针证据标记，才能标为托管供应商调用。正式聊天与手机界面仍另留证据。
- `observed_duration_ms` 是原始采集耗时；`model_generation_duration_ms` 是本轮模型生成耗时总和；`comparison_run_duration_ms` 是含必要补查的组别执行耗时。不能相加或取回放结果冒充一次实时用户体验。
- 可见请求数来自脚本注入的fetch边界；不猜供应商内部请求数、tokens或费用。共享函数内部未经过此边界的调用不能从该数字推算。
- 每条人工评估默认 `pending`。需核对实体、日期、约束、事实出处、实际增加的有用内容、错误或丢失发生在哪一层。HTTP 200、回答长度、链接数量都不等于能力验收通过。

## 人工能力记录

| 案例 / 组 | 新增有用内容 | 来源 / 事实性质 | 约束匹配 | 内容进入答案了吗 | 缺口与失败归因 | 判断 |
| --- | --- | --- | --- | --- | --- | --- |
| 本轮完整结果 | 见RESULTS.md、HOSTED-COMPARISON.md | 语义归属与事实可靠性分别记录 | 包含预算/忌口与错类型 | 保留完整原始输入/输出 | v13传输故障、v14修复与v15重点复验分开存档 | 接入通过，质量仍有边界 |

运行离线focused tests：`node --test tests/supplier-integration-harness.test.mjs`。这些测试包括真实适配器参数校验、真实writer的冻结资料交接，以及零请求默认、分组隔离、原始资料复用、失败归因、凭据脱敏与回放标签；网络结果均明确模拟，不证明真实平台内容能力。

## 本轮证据总入口

[RESULTS.md](./RESULTS.md)是最终报告；[HOSTED-COMPARISON.md](./HOSTED-COMPARISON.md)是六题×R0–R5人工比较；[DEPLOYMENT.md](./DEPLOYMENT.md)记录部署、故障与修复。

若原网址对Node/curl返回Cloudflare 403、普通Chrome正常可用，可以使用同源浏览器传输脚本（不绕过站点防护，不持久化测试令牌）：

```sh
export PLAYWRIGHT_MODULE_PATH=/path/to/playwright
node scripts/verify-suppliers-browser.mjs --collect --live --env-file .env.local --backend-url https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site --output new-hosted-capture
node tests/supplier-live-browser.mjs --live --release-label your-release --output docs/verification/supplier-integration/new-live-chat
```

该机器可用的Playwright位于`/Users/q/.codex/skills/huashu-design/node_modules/playwright`。不同机器自行提供模块路径。真实workerd兼容回归：`node tests/supplier-worker-compat.mjs`；该回归在实际运行时使用模拟外部返回，不调用供应商。
