# 复现与阅读记录

在项目根目录执行。比较基于同一 Git 工作副本的脏基线；归档保留已经指纹化的运行时与包锁。以下回放不需要查当前网页。使用已安装的项目 Node 依赖。

```sh
report=docs/verification/ticket-generalization-2026-11-28
audit_dir=$(mktemp -d)
mkdir -p "$audit_dir/baseline" "$audit_dir/candidate"
tar -xzf "$report/baseline-runtime.tar.gz" -C "$audit_dir/baseline"
tar -xzf "$report/candidate-runtime.tar.gz" -C "$audit_dir/candidate"
ln -s "$PWD/node_modules" "$audit_dir/baseline/node_modules"
ln -s "$PWD/node_modules" "$audit_dir/candidate/node_modules"
five=docs/verification/attraction-generalization-2026-11-18
chimelong=../output/chimelong-harness-2026-11-25
node scripts/audit-ticket-corpus.mjs --baseline "$audit_dir/baseline" --candidate "$audit_dir/candidate" --five-city "$five" --chimelong "$chimelong" --output "$audit_dir/corpus.json" --trace "$audit_dir/corpus.md"
node scripts/audit-ticket-comparison.mjs --mode history --revision baseline --runtime "$audit_dir/baseline" --out "$audit_dir/old" --five-archive "$five" --chimelong-archive "$chimelong"
node scripts/audit-ticket-comparison.mjs --mode history --revision candidate --runtime "$audit_dir/candidate" --out "$audit_dir/new" --five-archive "$five" --chimelong-archive "$chimelong"
node scripts/audit-ticket-comparison.mjs --mode history --revision candidate --replay-policy phase --runtime "$audit_dir/candidate" --out "$audit_dir/phase" --five-archive "$five" --chimelong-archive "$chimelong"
```

未来联网实验用新的独立已开售题面。旧日期到期后，脚本会拒绝将它用于联网。题面不含购票地址、标准价格或库存答案，只有研究所需的城市、日期、单人行程与问题。需要现有服务端凭据、Playwright 和 Chromium；测试时对两个冻结版本提供相同配置。完整的 24 次主运行及 4 次扩展运行已经存档，网络和模型输出会随时间变化。

```sh
node scripts/audit-ticket-pairs.mjs --cases "$public_questions" --baseline "$audit_dir/baseline" --candidate "$audit_dir/candidate" --out "$audit_dir/live" --env-file .env.local --browser-module "$playwright_module" --chromium "$chromium_executable"
node scripts/audit-ticket-calendar-browser.mjs "$playwright_module" "$chromium_executable"
```

- 历史 `replay` 按完整请求匹配；`phase-replay` 只在明示的同阶段借用原搜索返回；`corpus.json` 对 66 份文档逐条计算结果。历史正文由原采集文件、调用序号、候选序号及哈希定位。
- 未来 `live` 以正式单人运行首次响应评分。`calls` 是 HTTP 与日历动作观察，供应商首次调用可在应用内 trace 中查看。`events` 记录候选准入和拒绝，`articles`、`evidence` 与 `writer_inputs` 记录研究、选择及写手输入。`diagnostics` 是逐页单独运行抽取，不等于正式工具曾读取并采用该页。没有匹配到来源时不推测拒绝原因。
- `party-two-pilot`、`wording`、`supplier-diagnostic` 各保留 4 份补充运行。试验期间合计 24 次主运行、4 次预登记替补扩展和 12 次先导或诊断运行。仅主运行用于覆盖率及工具总数。模型仅保存业务结果、输入哈希、用量与公开来源。
