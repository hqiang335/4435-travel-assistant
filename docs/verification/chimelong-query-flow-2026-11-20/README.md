# 长隆查询流程核验

日期：2026-11-20；访问日：2026-11-21；问题：`票价信息`。结论为**未通过**：父级度假区丢弃有效网页，子园区混入其他园区价格。没有产品修改或新部署。

详细流程图和根因见[调研报告](../../research/chimelong-query-flow-2026-11-20.md)。

## 文件说明

- `cases.json`：两种地点粒度，不把子园区看作与父级度假区等价的成功重试。
- `resort-discovery.json` / `safari-discovery.json`：现有高德搜索接口返回；父级度假区带官网字段。
- `resort-ticket.json` / `safari-ticket.json`：本地完整助手的真实请求、Search/Fetch 正文、模型调用、进度、证据与最终答案；凭证已脱敏。
- `browser/resort-ticket.json`：线上同源 API 新会话复现；含首进度、首答案、总耗时和服务端可观测数据，不是用户原始截图请求。
- `trace-analysis.json`：从原始日志提取的名称窗口命中、正文长度、解析证据数等。
- `diagnostic-replay.json`：零网络原文回放，修改匹配名称后证据数变化；同时记录仅补官网 URL 仍不能生成官方资料配置。不是产品修复。
- `manual-official-ticket.json` / `manual-ctrip-safari.json` / `manual-fliggy-happyworld.json`：人工找到 URL 后，用现有 Fetch 接口只读探测。和自动流程结果分开统计。
- `assessment.json`：可读指标、结论和版本摘要。
- `integrity.json`：本目录其他证据文件的 SHA-256、JSON 解析及已配置凭证扫描结果；不含凭证值。

## 复现方法

在项目目录运行；已有证据不覆盖。新一轮自动助手测试应指定新的输出目录，并放入同一 `cases.json`，保留上轮结果。

```sh
node scripts/audit-attraction-generalization.mjs --live --date 2026-11-21 --output docs/verification/chimelong-query-flow-2026-11-20 --cases resort-ticket,safari-ticket
node scripts/audit-attraction-generalization-browser.mjs --live --browser-bin /Users/q/.npm-global/bin/agent-browser --session chimelong-flow-audit --input docs/verification/chimelong-query-flow-2026-11-20 --output docs/verification/chimelong-query-flow-2026-11-20/browser --cases resort-ticket
node scripts/audit-chimelong-query-flow.mjs --live
```

浏览器脚本需要在该独立 session 预先打开已部署站点。最后一个脚本只针对本次证据目录做一次性诊断，`wx` 防止覆盖已有诊断证据；省略 `--live` 则仅做离线回放。没有添加新的平台 API 或修改 `.env.local`。

本轮验证范围：真实完整助手、本地过滤回放、线上同源 API、人工 URL 对照、诊断脚本静态检查及证据完整性。没有重新运行全产品构建和历史单元测试，也没有进行新的真机 UI 或图片 OCR 测试；不把静态检查视为上述产品缺陷已修复。
