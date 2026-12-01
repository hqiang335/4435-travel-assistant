# 账号和跨设备同步验收

验收从网页里的注册、登录、创建行程、记账和手动保存偏好开始。两个独立的 Chrome 浏览器环境分别使用桌面和手机尺寸，共用同一个本地慢行服务。截图中的行程和支出均为验收时新建的数据。

2026 年 12 月 1 日，分别使用新账号和干净的浏览器环境跑了两轮，每轮九项检查全部通过。手机登录后读回了桌面游客的 08:30 出发时间、28.50 元茶点、手动偏好和完整问答。手机新增 18 元地铁票后，桌面已打开的费用页自动显示 46.50 元。桌面断网登记 5 元后，手机在桌面重连时更新为 51.50 元。手机删除这笔支出后，桌面自动回到 46.50 元。[首次完整验收](./browser-results.json) · [新账号复测](./browser-repeat.json)

| 手机上恢复的游客账单 | 桌面收到手机的记账 |
| --- | --- |
| <img src="./mobile-imported-expense.png" alt="手机恢复茶点支出，个人实付 28.50 元" width="220"> | <img src="./desktop-autosync.png" alt="桌面收到地铁票支出，个人实付变为 46.50 元" width="630"> |

还验证了同一账号在新设备上打开历史对话，以及同一设备换账号后恢复为独立的空工作区。[手机端历史对话](./mobile-restored-conversation.png) · [第二个账号的初始页面](./mobile-isolated-workspace.png)

## 在本机复跑

需要项目支持的 Node.js、Chrome 和 Playwright。先在项目根目录启动带独立 SQLite 数据文件的服务。

```sh
test_dir=$(mktemp -d)
MANXING_DB_PATH="$test_dir/manxing.sqlite" node scripts/preview-local.mjs --host 127.0.0.1 --port 4206
```

在第二个终端运行验收。Playwright 已安装在项目之外时，可将 `PLAYWRIGHT_MODULE_PATH` 指向它的 `index.mjs`。也可以临时安装。

```sh
qa_tools=$(mktemp -d)
npm install --prefix "$qa_tools" playwright
export PLAYWRIGHT_MODULE_PATH="$qa_tools/node_modules/playwright/index.mjs"
```

```sh
node scripts/verify-account-sync-browser.mjs --url http://127.0.0.1:4206 --out /tmp/manxing-account-evidence
```

脚本每次创建两个临时测试账号，密码只存放在测试进程内存里。验收通过会写出 `browser-results.json` 和界面截图。可检查报告中的浏览器版本、手机和桌面尺寸、账号接口的 HTTP 状态及 SQLite 返回的记录类型。

## 验收范围

| 场景 | 判断依据 |
| --- | --- |
| 游客资料和注册 | 桌面游客创建行程、费用、偏好和一段问答。注册后先检查空账号，用户点选导入后再读回账号中的资料。 |
| 第二台设备 | 在全新手机浏览器环境登录同一账号，打开行程和历史对话，从 UI 核对原金额、偏好和问答全文。 |
| 在线自动同步 | 手机新增交通费，已打开费用页的桌面自动显示记录和新总额。刷新后再次核对。 |
| 离线修改 | 桌面断网时添加费用，另一端读取的服务器记录仍为原值。桌面联网后，手机自动出现新的支出。 |
| 删除传播 | 手机删除一笔消费，桌面自动移除同一条费用并更新实付合计。 |
| 访问隔离 | 在无账号的设备上，私有工作区接口返回 401。退出后再注册另一账号得到空工作区，原账号可继续访问自己的数据。 |
| 原游客资料 | 在最初创建游客行程的设备退出账号，可重新进入原游客行程，核对原金额。 |

两端均操作同一套真实网页、账号接口和 SQLite 数据库。聊天使用一句问候，因此这次验收衡量的是问答历史的持久化。手机端采用 Chrome 手机视口，线上原址的 ChatGPT 登录与 D1 有各自的部署验收记录。

## 原网址发布验收

12 月 1 日，GitHub 将账号同步和 LangGraph 版本合入 `main`。发布标签为 `manxing-final-2026-12-01`。原慢行网址运行 Sites v29，应用代码对应 Git 提交 `78deedc`。随后的提交补全发布记录。[整合 PR #51](https://github.com/hqiang335/4435-travel-assistant/pull/51) · [合并前持续集成](https://github.com/hqiang335/4435-travel-assistant/actions/runs/46600957506) · [最终版 README 和架构图](../../../README.md#工作原理)

| 检查 | 实际观察 |
| --- | --- |
| 原站登录 | 在访客浏览器打开欢迎页，点击「登录」，页面显示「使用 ChatGPT 登录」。 |
| 线上数据库 | 会话接口读取 D1 工作区表后报告数据库就绪。访客请求个人工作区得到「请重新登录当前账号」。 |
| 线上天气 | 浏览器向原站查询广州番禺 2026 年 12 月 2 日的天气，和风返回当天 00:00 至 23:00 的 24 个整点预报。 |
| 数据写入与隔离 | 本地 Chrome 双会话验收覆盖 SQLite 的双向写入。本地 Worker 应用 D1 迁移后，以两个测试身份验证写入、隔离、版本冲突和删除。线上同一 ChatGPT 账号在两台已登录设备之间的写入与读回仍待实测。 |

复验时，使用相同的慢行网址和 ChatGPT 账号，在两台设备上分别打开「费用」。在一台设备新增一笔测试支出，观察另一台已打开页面上的总额，然后在第二台删除并回到第一台核对总额。[原站](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site) · [Worker 与 D1 验收脚本](../../../scripts/verify-account-d1.mjs)
