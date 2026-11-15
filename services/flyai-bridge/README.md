# 飞猪官方 CLI 的 Node 桥接

此服务只允许已审阅的飞猪只读搜索命令。它运行未修改的 `@fly-ai/flyai-cli@1.0.16`，不提取或移植客户端签名材料。现有 Worker 通过 HTTPS 调用此服务；美团仍由 Worker 直接调用已验证 HTTP 接口。

## 配置

桥接端需要 `FLYAI_API_KEY`、`FLYAI_CLI_PATH` 和独立的 `FLYAI_BRIDGE_TOKEN`。桥接 Token 至少 24 字符；使用随机服务间密钥，不复用供应商 Key。`FLYAI_CLI_PATH` 指向官方包中的原始入口文件，其 SHA-1 必须是 `65fdf6c4e1121d84ebbe8598d7eb8064081f8a57`。校验失败不会运行客户端。

Worker 配置 `FLYAI_BRIDGE_URL`（完整处理器 URL，或使用默认 `/v1/flyai/query` 的服务根地址）与同一桥接 Token。正式环境使用 HTTPS；本机环回地址允许 HTTP。美团配置 `MEITUAN_DEVELOPER_TOKEN`，兼容原来的 `MEITUAN_HT_TOKEN`。

若托管使用 Vercel Deployment Protection，保留其保护设置，可在 Worker 服务端配置正式 Automation Bypass 对应的 `FLYAI_VERCEL_BYPASS_TOKEN`。客户端只向飞猪桥接发送该值的 `x-vercel-protection-bypass` 请求头，不发送给美团，也不将其写入返回结果或日志。

## 运行与托管

本机启动：`node services/flyai-bridge/server.mjs`。默认监听 `127.0.0.1:8789`；托管可配置 `PORT` 和 `FLYAI_BRIDGE_HOST`。

Node/Vercel 函数可导入 `createFlyaiBridgeHandler` 并导出 `createFlyaiBridgeHandler()` 的返回值。它兼容流式请求体和托管平台预解析的 `req.body`。`executeFlyai(request, env, options)` 可独立测试；只有该执行函数使用 Node 子进程。Worker 只导入 `lib/travel-suppliers.mjs`。

`GET /healthz` 不调用飞猪，只返回配置是否存在与协议/CLI版本。不能用此健康响应宣称上游查询通过。实例内同时执行的请求默认最多两个；跨实例总用量仍由应用调用预算和托管平台控制。

`POST` 请求包含 `version: 1`、唯一 `request_id` 和 `request`，其中 request 为 `queryTravelSupplier` 的标准化飞猪请求。认证使用独立的 `Authorization: Bearer <bridge token>`。桥接不接受任意命令、URL或 argv。响应保留原始成功 JSON；超时、取消和超大输出为显式失败，不静默裁短。

`preferences` 的 JSON 序列化长度上限为 24,000 个 JavaScript 字符单元；它包含已确认条件和用户历史。桥接与受鉴权探针的完整请求体上限统一为 128 KiB，按 UTF-8 字节计算，适用于流式和平台预解析请求。超出字段限制返回 `invalid_request`，超出请求字节限制返回 HTTP 413；均不会截断后继续执行。修改这些共享限制后，必须同时重新部署 Worker 和 Node 桥接，旧桥接仍会执行原来的容量限制。

默认 CLI 截止 115 秒，Worker 客户端默认 120 秒；调用方可用共享 AbortSignal 提前取消。部署函数的最大运行时间应覆盖该执行窗口与网络开销。托管环境必须包含原始 CLI 文件并允许 Node 子进程；不能把本机探针或构建成功当实际托管调用证据。

## 验证

`node --test tests/travel-suppliers.test.mjs tests/flyai-bridge.test.mjs`

单测使用模拟返回和子进程，不查询供应商。正式验收需另在目标后端完成景点和语义调用，并记录真实结果、失败状态、地图身份匹配和内容增益。响应链接均是供应商提供的线索，尚未独立核验；坐标系未声明时保持未知。
