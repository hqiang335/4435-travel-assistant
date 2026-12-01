# 原生联网对照证据

报告：[DeepSeek 原生联网对照](../../research/deepseek-native-web-search-2026-11-20.md)。测试于 2026-11-20，目标访问日 2026-11-21。本地审计代码基线 `1690063`，上一个产品实现提交 `ae9e8ea`；本轮未修改产品运行时或部署。

## 文件与统计范围

- `cases.json`：8 个问题及城市／地点 ID。
- `*-current-1.json`、`*-native-fast-1.json`、`*-native-thinking-1.json`：首轮 24 次真实完整路径请求。
- 上述三种方法的 `*-2.json`：三个困难案例的 9 次重复；没有覆盖或挑掉失败答案。
- `*-preserved-extraction-1.json`：5 次诊断；复用本轮 A 的网页原文，再真实调用一次模型，不重新搜索；不是新产品流程。
- `metrics.json`：首轮 n=8 的时长；`repeat-metrics.json`：重复 n=3 与合并 n=11 分开统计。
- `assessment.json`：人工逐例评价，区分核心覆盖、明确错误及未核实项；没有宣称整题全部正确的准确率。
- `reference-checks.json`：独立参考和复核限制。`happy-ticket-reference.jpg` 与本次产品读取图片同哈希，原图于此前留存，本轮重新目视核对。
- `integrity.json`：证据文件哈希、数目与校验结果，不含自身哈希。

原生答案中的引用来自 `annotations`，不是文本内伪造的 `[1]`。所有原生样本均检查了 Unicode 码点区间；这只验证引用位置，不证明每项引用真的支持该句。保留 `server_tool_calls`、事件、来源及 usage 的审计字段，移除签名／恢复内容与推理正文；因此这些文件不能用于原生多轮状态恢复测试。

现有流程的 token／工具 observability 对底层读图等路径覆盖不完整，不能与原生 usage 简单相加比较总成本。耗时记录包含完整返回等待。记录的 40 个深度 `open_page` 动作和 usage 中 1 次 `tool_fetch` 属于不同统计口径。

## 复跑

在仓库根目录使用已有 `.env.local` 配置；不要将密钥写入命令或提交。默认无 `--live` 时只打印计划，不发请求。

```bash
node scripts/audit-native-web-search.mjs
node scripts/audit-preserved-source-extraction.mjs
```

重新测量时先建立新的输出目录并复制 `cases.json`，再传入 `--output`；原目录已有文件会被保留。

```bash
node scripts/audit-native-web-search.mjs --live --output /tmp/native-web-new-run --as-of 2026-11-20 --date 2026-11-21
node scripts/audit-native-web-search.mjs --live --output /tmp/native-web-new-run --cases resort-ticket,safari-ticket,happy-ticket --repeats 2 --as-of 2026-11-20 --date 2026-11-21
```

日期参数用于固定历史问题，不会把新的网页状态变回历史快照。要测当前可用性，必须更新日期并重新核对来源。诊断脚本固定读取本轮证据目录，保留现有结果；调整目录做新实验时需同时记录相应基线与日期。

## 验证边界

本轮只涉及审计脚本与文档。脚本 `node --check`、相关 ESLint、只读 dry-run、JSON 完整性、密钥值扫描、文档相对链接和 OpenSpec 严格结构检查通过后记录在 `integrity.json`。没有重复运行整套产品构建／浏览器测试，因为没有产品代码变更；更没有把脚本通过当成线上问题已修复。
