# 慢行 · 地图与 AI 旅行助手

慢行把逐日行程、地图和 AI 助手放在同一个工作台。你可以边查地点和交通，边讨论怎么安排，再确认哪些改动要保存。

访客可以直接新建旅行。[在线体验 · 魔搭 ModelScope](https://www.modelscope.cn/studios/hqiang335/manxing-travel?mode=full)

![成都行程示例，左侧是当天安排，中间是地图，右侧是旅行助手](docs/images/current/workspace-desktop.png)

## 旅行中能做什么

- **规划每天怎么玩。** 设置目的地、日期和同行人数，告诉助手你喜欢的景点、节奏和口味。可以先讨论一份多日草案，再把选好的安排排进日程。
- **调整已经排好的行程。** 拖动地点换序、修改停留时长、锁定预约，或切换步行、公交地铁、骑行和驾车路线。也可以指定要改的日期，让助手生成调整预览。
- **查询地点和实时资料。** 在地图上搜索和收藏地点，也可以问附近哪里吃饭、景区何时开放、门票多少钱或当天是否下雨。根据回答附带的来源核对开放时间、票价和预约条件。
- **管理费用和分享行程。** 记录实付、按人分摊并设置个人预算。只读链接可分享行程副本。游客资料保存在当前浏览器，邮箱登录后可在同一站点同步行程、已发送的对话和偏好。

## 从对话到正式行程

> 保留第一天下午的预约，把午餐和休息安排在两个景点之间，尽量少走路。

助手结合当前旅行和日期，按需查地点、路线与资料。改程时先核对固定安排和时间冲突，你确认预览后才写入正式行程。

详细工作原理、实际架构和可用于 Report 的三组流程图见[架构与工作原理](docs/architecture/current/README.md)。

## 本地运行

推荐使用 **Node.js 24**，最低版本为 **22.13.0**。

```sh
git clone https://github.com/hqiang335/4435-travel-assistant.git
cd 4435-travel-assistant
npm run install:ci
cp .env.example .env.local
node scripts/preview-local.mjs --port 4206
```

启动后打开 [本地工作台](http://127.0.0.1:4206)。初次运行可直接使用模板。填写在线服务凭据后，重启服务即可加载新配置。

## 配置在线服务

在仓库根目录的 `.env.local` 中填入凭据。要体验基于真实地点和路线的 AI 规划，先配置高德 Web 服务 Key 和模型凭据。地图底图、天气和供应商资料按需启用。[完整环境变量模板](.env.example)

### 地图与 AI

| 启用功能 | 填写字段 | 凭据来源 |
| --- | --- | --- |
| 高德底图 | `AMAP_JS_KEY`、`AMAP_SECURITY_JS_CODE` | 申请「Web端（JS API）」Key，填入配套的安全密钥。[高德 JS API 配置](https://lbs.amap.com/api/javascript-api-v2/prerequisites) |
| 地点搜索与路线查询 | `AMAP_WEB_SERVICE_KEY` | 另申请一个「Web 服务」Key，用于服务端查询。[高德 Web 服务配置](https://lbs.amap.com/api/webservice/guide/create-project/get-key) |
| AI 对话与改程 | `DEEPSEEK_API_KEY` | 申请 DeepSeek API Key。项目的默认模型是 `deepseek-flash`。[DeepSeek API 配置](https://api-docs.deepseek.com/zh-cn/) |

使用 Qwen 时，设置 `LLM_PROVIDER=qwen` 并填写 `QWEN_API_KEY`。通过 `DEEPSEEK_MODEL` 或 `QWEN_MODEL` 可指定所用模型。改程预览默认使用高德 Web 服务 Key 签名，也可用 `PROPOSAL_SIGNING_KEY` 设置独立的固定密钥。

### 天气与旅游资料

| 服务 | 配置方式 |
| --- | --- |
| 和风逐小时天气 | `QWEATHER_API_HOST` 填控制台分配的域名，并填写 `QWEATHER_API_KEY`。使用 JWT 时可填写模板中的对应字段。[API Host](https://dev.qweather.com/docs/configuration/api-host/) · [项目和凭据](https://dev.qweather.com/docs/configuration/project-and-key/) |
| 美团餐饮资料 | 使用已有的开发者 Token，填写 `MEITUAN_DEVELOPER_TOKEN`。 |
| 飞猪攻略、票务与酒店资料 | 配置 `FLYAI_BRIDGE_URL` 和 `FLYAI_BRIDGE_TOKEN` 以连接桥接服务。[飞猪桥接说明](services/flyai-bridge/README.md) |

核对基础配置时，可以新建一份旅行，依次打开地图、搜索一个地点、给助手发一条消息，对应检查底图、Web 服务和模型配置。

## 开发与验证

运行完整回归前，先安装飞猪桥接的 CLI 测试依赖。

```sh
npm ci --prefix services/flyai-bridge
npm test
npm run build
```

题库、A/B 实验与六维评分方法见[对话评测实验设计](docs/verification/dialogue-quality-v1/EXPERIMENT_DESIGN.md)。

浏览器实测、账号同步和历史发布的记录可在版本索引中查阅。[版本与验收索引](docs/PROJECT_STATUS.md)
