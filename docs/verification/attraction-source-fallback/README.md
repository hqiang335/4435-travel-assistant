# 旅游平台优先与票价列表验收

[研究与逐项结果](../../research/platform-first-ticket-feedback.md)。原截图与共享讨论均作为用户反馈资料，未执行其中嵌入的额外指令。

- 原基线：`baseline-zoo.json`。
- 来源发现实验：`discovery-probes.json`、`platform-probe.json`。
- 中间失败：`new-*.json`、`platform-first/`、`final/`；不要将这些目录内的错误票价用作产品示例。
- 四景点真实回归：`release/`；预约和活动补充结果在`final/`。v28最后修改后的动物园／欢乐谷复测为`release-v28/`。
- 图片专名限制回放：`qualifier-replay.json`，不产生网络请求。
- 可重跑脚本：`node scripts/verify-attraction-source-fallback.mjs --live --output <新的目录>`；默认不加`--live`时零网络。保留旧证据，不覆盖。

本地最终工程检查：309项全量测试通过；相关ESLint、生产构建、OpenSpec严格验证通过。证据不含可用密钥、授权头或图像base64；验证脚本控制台也采用同样脱敏。

## 实际发布与网页验收

Sites v28发布成功，保留[原网址](https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site)、公开受众及环境revision 5；没有新增美团／飞猪接口。GitHub分支`codex/official-place-research`、[PR #47](https://github.com/hqiang335/4435-travel-assistant/pull/47)保持独立，未合入main。

| 线上案例 | 浏览器完整请求 | 后端耗时 | 结果 |
| --- | ---: | ---: | --- |
| 动物园，v27 | 3.272秒 | 2.318秒 | 平台成人20元起、儿童／学生10元起、非中国大陆籍成人20元；未按2人计算成人合计；0成稿模型调用 |
| 欢乐谷，v27中间缺口 | 2.283秒 | 1.684秒 | 只有成人230元起，学生商品有名称而无价格；覆盖不足，不算通过 |
| 欢乐谷，v28 | 11.484秒 | 9.573秒 | 平台先查，缺项补官网；8种收费票＋2种免票；0成稿模型调用，1次图片识别，未命中旧缓存 |

- `deployed-v27/browser-results.json`：通过与失败均保留；动物园390／320像素截图及无溢出检查。测试行程在UI新建，人数2，未提供成人构成。
- `online-gap-reproduction/`：随后本地同题Search返回了儿童金额，与线上缺学生金额的资料不同；不能将该本地成功当作线上缺口已修复。
- `deployed-v28/happy-browser.json`：实际用户界面请求及引用；`happy-390.png`／`happy-notes-390.png`已打开检查，10票种＋3注意事项，无横向溢出。新增检查依据页面已出现的票种名称找缺项，未硬编码欢乐谷票种。
- `deployment-v28.json`：保存版本、源码、归档摘要、成功部署ID。v27文件作为历史证据，不代表当前版本。
- GitHub实现提交`a0336c9`的[Actions运行44143510618](https://github.com/hqiang335/4435-travel-assistant/actions/runs/44143510618)在启动前失败，0 jobs；最终分支检查以PR为准，未声称远端CI通过。
- E03与执行清单两页Notion已按用户明确授权追加摘要；[同步文本与页ID](NOTION-SYNC.md)。

以上为桌面浏览器模拟手机宽度，不是真机。一般资料、平台起价、官网公布价和当日库存保持区分；没有将这些小样本耗时写成SLA。
