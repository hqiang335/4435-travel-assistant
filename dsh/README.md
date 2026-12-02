# DSH 迁移脚手架（Design only）

本目录是"用 DeepSeek Harness 重新设计慢行 Agents 架构"的**脚手架与占位**，不是已安装的运行时代码。完整设计见 [`docs/dsh-architecture.md`](../docs/dsh-architecture.md)，分阶段迁移见 [`docs/migration-to-dsh.md`](../docs/migration-to-dsh.md)。

## 目录

```
dsh/
├── preset/
│   └── manxing.patch.yml      # 慢行 Agent preset 声明（composition）
├── mcp/
│   └── amap-maps/
│       ├── package.json        # 高德 MCP 配置型 bundle
│       └── cordis.patch.yml
└── skills/                     # TODO：4 个领域 Skill（票价核验/攻略/改程/交付审阅）
```

## 安装状态

- 未安装、未启用任何 bundle；不改 profile、不改产品代码。
- `preset/` 与 `mcp/` 是依据 DSH 文档格式写的**设计脚手架**，安装前需按 `docs/dsh-architecture.md` §7 逐项核对 live API 后再落地。

## 落地顺序（对应迁移路线）

1. **Phase 0**：把评测装置（`output/main59-jchen-comparison-2026-12-02/` 的 `run-travel/run-agency/check-public-price-references`）接成 CI 回归门禁。
2. **Phase 1**：只动 `lib/assistant-model.mjs` 参数做模型+推理 A/B（零架构改动）。
3. **Phase 2**：安装 `mcp/amap-maps`（高德 MCP）+ 把飞猪桥/美团/和风/日历封装成原生工具。
4. **Phase 3**：落地 `preset/manxing.patch.yml` + `skills/` + 结构化工具 + 子代理，替换 LangGraph 循环。
5. **Phase 4**：`app/api/assistant/route.ts` 改成 DSH SDK/ACP 客户端。
