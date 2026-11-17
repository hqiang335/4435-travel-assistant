# 五城市泛化审计证据

日期：2026-11-18。完整结论见[调研报告](../../research/attraction-generalization-2026-11-18.md)。产品实现保持`ae9e8ea0cbde737fb5588cdb5e58a70f5fe9fd2e`，没有应用修复或部署。

## 文件口径

- `cases.json`：五个真实高德POI和选样理由。`*-discovery.json`保留查找候选，`*-detail.json`保留追加详情采集；其中小河追加详情返回429限流，原样保留。该附加请求在15问之后，不混入问答耗时；15问内身份查询已有返回。
- 根目录`*-ticket.json`、`*-reservation.json`、`*-activities.json`：15次本地完整助手入口的真实网络调用。含输入、原始网页响应、模型响应、答案、引用、阶段和耗时；密钥已脱敏。`calls`不保证捕获供应商内部所有传输，供应商调用数与耗时以`result.observability`为准。
- `assessment.json`：逐项人工判断。`fail`8、`partial`3、`insufficient`4；不是把所有返回文本判为全错，也不是总体准确率估计。
- `reference-checks.json`：9项独立政府／场馆及已读取平台正文核对，逐项记录支持内容和未验证范围；没有将搜索摘要当作付款价或全量活动目录。
- `metrics.json`：由保存结果计算的样本数、每类中位／范围、模型调用数、线上时延及403尝试。没有将失败重试替换成成功记录。
- `online/`：直接Node请求已部署站点的3次原始失败，HTTP403返回HTML。是该访问方式的失败，不是完整助手答案，也不进入回答时延统计。
- `browser/`：独立Chrome会话对同一站点的3次同源API调用，均HTTP200；三个内容缺陷仍存在。时间从浏览器fetch开始到NDJSON结果收到，不含页面操作或渲染；非真机测试。会话令牌已省略。
- `alias-replay.json`：用保存的苏博／同程原文做名称匹配诊断，0网络。只改变输入别称，证据条数分别0→8、0→4；不能当成产品修复或实时查询成功。

## 重跑

在仓库根目录运行。复测必须用**新的输出目录**，脚本拒绝覆盖原始记录。不传`--live`只打印计划，不发网络请求。

```sh
node scripts/audit-attraction-generalization.mjs
node scripts/audit-attraction-generalization.mjs --live --discover --output /tmp/new-attraction-audit
# 检查发现的POI，向新目录写入cases.json；不能自动选第一个同名候选。
node scripts/audit-attraction-generalization.mjs --live --details --output /tmp/new-attraction-audit
```

本地使用现有`.env.local`，不在命令或日志打印密钥。不新增美团或飞猪授权；已有供应商可能因实际Coordinator路由被调用。

线上复测使用已安装的agent-browser和独立会话：

```sh
agent-browser --session generalization-audit open https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site
node scripts/audit-attraction-generalization-browser.mjs --live --input /tmp/new-attraction-audit --output /tmp/new-attraction-browser
agent-browser --session generalization-audit close
```

如果子进程找不到CLI，可用`--browser-bin /absolute/path/to/agent-browser`明确可执行文件位置。本轮最初一次CLI路径错误发生在发请求之前，修正路径后才开始3项浏览器复测。原始本地用例日期固定2026-11-18；改变测试日期须显式传`--date`，浏览器复测沿用本地记录的输入日期。

## 验证边界

本轮审查Markdown结构与内容，未做新一轮UI布局或OCR正确率测试。官方页面／原平台正文的独立核对及日期限制列在调研报告；未知的现场强制预约、付款价、登录后余票不以常识补齐。研究代码的静态检查与JSON完整性检查不能替代15问的失败结论。

本轮检查已通过：两份审计脚本ESLint与Node语法检查、无`--live`时零网络计划输出、15份本地／3份浏览器结果数量与结构检查、已配置密钥明文扫描、内部Markdown链接检查、OpenSpec严格结构校验及`git diff --check`。`integrity.json`记录JSON证据SHA-256；没有重复运行产品全量测试或构建，因为产品运行代码未改。
