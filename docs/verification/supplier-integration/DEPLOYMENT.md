# 第一层供应商接入：部署记录

日期：2026-11-14。云端配置与服务访问令牌由用户明确授权；密钥不进入前端或 Git。

| 项目 | 已验证状态 |
|---|---|
| 原 Sites 应用 | 版本 13，发布成功，保持 public 访问范围 |
| 线上网址 | https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site |
| Sites 源提交 | `a29697a466809953357649a7c9478540e9e8e6ad` |
| Sites 部署 ID | `appgdep_6af866e29cf48191a21ffbbe1a1bbd61` |
| 运行时环境版本 | 5 |
| 飞猪桥接项目 | Vercel `hqiang335s-projects/manxing-flyai-bridge` |
| 飞猪桥接部署 | `dpl_4QSKoFpoJ825xJxCgCdw88U932uc`，READY |
| 飞猪桥接地址 | https://manxing-flyai-bridge.vercel.app |
| 飞猪官方 CLI | `@fly-ai/flyai-cli@1.0.16`，固定包与入口 SHA-1；Node 22 |
| 安全配置 | 保留默认 Vercel SSO；正式 automation token + 独立 bridge bearer token |

Sites Worker 直接调用美团 HTTP；飞猪通过 HTTPS 调用 Node 桥接，由桥接启动未修改的官方 CLI。FlyAI API Key 仅存桥接服务器；美团 Token、桥接令牌、Vercel 服务访问令牌及测试探针令牌仅存 Sites 运行时秘密配置。

Vercel 连接创建自动化令牌返回 403 后，由用户在项目控制台配置正式令牌，并从本地 `.env.local` 读取到 Sites。没有关闭 SSO。曾生成单部署 24 小时官方分享访问令牌用于健康检查，未用于正式应用调用；正式令牌配置后已撤销这项临时分享。

部署成功、健康检查成功均不等于供应商查询成功。真实线上查询证据另见 `hosted-v13/`、`live-chat-v13/`（生成完成后才能据其验收）。本机 Node/curl 请求 Sites 命中 Cloudflare 403，普通 Chrome 可正常 HTTP 200 访问；因此线上验收使用正常 Chrome 同源请求，不修改站点防护。

发布暂存目录仅推送本次运行代码和必要验证脚本；没有混入本机旧截图、历史产物或 `.env.local`。本机 Git 分支与 Sites 来源仓库有不同历史，使用隔离发布目录同步同一份已审阅代码，没有强推或覆盖本机历史。

## 版本13真实验收暴露的故障（已保留原始证据）

- 飞猪云端POI探针返回 `bridge_unavailable`，没有取得上游资料；全城聊天两家供应商均在0ms失败，不能记为供应商内容缺失。
- 在真实本地 workerd/Miniflare 复现：`redirect: error` 构造请求立即抛 TypeError；`manual` 可用。美团、飞猪、DeepSeek Search共用的这个参数与Cloudflare不兼容；Node mock没有覆盖运行时差异。修复采用manual并拒绝3xx，不跨站转发鉴权头。依据：[Cloudflare Request官方文档](https://developers.cloudflare.com/workers/runtime-apis/request/)。
- 宽窄巷子、青羊宫、大妙宽窄店的coordinator正确识别place问题，但地图多候选先返回澄清，阻断供应商查询。只读研究应保留实体名继续取得资料，同时不冒绑定地图ID；导航和行程修改仍要求明确身份。
- v13失败存于 `hosted-v13/smoke-poi.json`、`live-chat-v13/`，修复后的版本与验收单独保存，不覆盖这些记录。

## 版本14修复发布

- 已发布版本14，原网址与public访问范围不变，环境版本仍为5。
- 源提交：`2a82cfba676e43e3ae579a5c92fdbc2cdd9b35ab`。部署：`appgdep_6af869a2eafc8191a4d130b8d85ab9f5`，发布成功。
- 168项Node回归、OpenSpec严格检查、正式构建通过。独立真实workerd兼容回归验证两个供应商及Search/Fetch请求参数可用，3xx不跟随；记录见`worker-compat.json`。
- 真实云端飞猪POI smoke已通过：Sites→Vercel→官方CLI返回四川博物院候选。证据`hosted-v14/smoke-poi.json`。后续语义/聊天验收在独立v14目录继续保存。

## 版本15收尾发布

- 版本15发布成功，源提交`8a7534c6e8e32a9fe263b12c25f21ce7ed012808`；部署`appgdep_6af86c2c03f88191848f9ff6011d0d97`，环境仍为5。
- 修复实测出现的`[citation:n]`编号归一、中文来源前缀与Markdown链接吞入后文；原始平台返回不改写。补充面向旅行者表达、单一分店不升级品牌菜、减少重复提醒的writer规则。
- 169项Node回归通过；正式构建、独立workerd、相关ESLint和OpenSpec检查通过。
- 六题R0–R5对照固定复用v14云端快照，writer采用最终规则；v14捕获时的链接瑕疵仍保留在原始快照，不回写历史证据。v15最终重点复验另存`live-chat-v15/`。
