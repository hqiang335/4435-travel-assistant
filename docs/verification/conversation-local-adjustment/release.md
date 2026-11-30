# v12 发布记录（2026-11-28）

已发布至原固定网址：https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site

- 版本：v12；现有public访问范围保持。
- Site：appgprj_6af6aedc4b94819186e2fca30c81c3d5
- 源码提交：1b8b831d94c091c31bb969fcd399731263fa7a33
- 版本ID：appgprj_6af6aedc4b94819186e2fca30c81c3d5~appgver_0937728f156c8191a27128da65b4cc34
- 部署ID：appgdep_6b0ade9c00648191bd30bcc58f1370da
- 原生发布工具返回：succeeded；环境修订3。
- 构建：Sites source helper完成构建、源码推送与归档，归档SHA256 de3cc10efac757153c68e959262204ce997e1b29b7ebcb22349ecf1790624489。仅同步到此Site来源仓库，未推送GitHub。

## 线上验证

production.json保留线上请求和核算摘要。

1. 新local-adjustment、photo-viewer、reschedule入口、撤回状态校验模块均HTTP200且包含本轮实现。
2. 首次双站联合预览一次成功，人民公园45分钟、宽窄巷子40分钟，酒店原样，运行规则2.1.0，真实模型3次调用、地图5次调用。
3. 线上签名接受HTTP200，返回version=2且活动与预览完全一致。正式浏览器持久化、刷新读回及撤回另由本地同版GUI验收覆盖；不把无状态API返回等同于用户浏览器已经保存。
4. 已接受后的只读核对HTTP200，45/40分钟正确，没有新提案或行程修改。

## 验证边界

内置浏览器自动打开生产域名时30秒超时，未取得生产GUI截图；未将该项记为通过。线上静态资产、模型、路线与接受API验证均通过；手机和桌面GUI验收使用同一源代码的本地服务，截图见acceptance.md。Notion两页重新读取仍404，未同步其进度。

开发与自验已完成；用户正式验收待进行。建议按acceptance.md的五组流程检查，尤其关注两站→看图介绍→仅换一站→接受→刷新/撤回，以及固定预约/车票冲突的取舍。

## v13 · 2026-11-29

- 用户确认范围：预览状态修复、过期更新核算、委托室内组合、撤出成都两日慢游入口；原定位按钮接入前台真实定位、保持缩放、手动选点、模型按位置及偏好查周边与路线。
- 固定Site仍为 https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site ，公开范围不变。
- 开发提交38b69218d817cf32ee35dc7fb176d897f0b0022e；发布源提交94c2f5e46cf464cc54fb8a2f31f4fa5276b8a1c0。
- 版本13：appgprj_6af6aedc4b94819186e2fca30c81c3d5~appgver_62bfd3f21e008191ab755d6317d6450d。
- 部署appgdep_6b0c33c126548191ab645ea762ffe569，succeeded，2026-11-29T14:16:45.403119+00:00，环境修订3。
- 发布包sha256:737f92e7a0e29bf608caa396a1b71c72c4a0e6e82e450ddf555a8467a15aa0f0，2734080字节。
- 生产检查：新静态模块HTTP200；首问45/40联合预览与签名接受HTTP200、version2；真实高德WGS84转换HTTP200；成都行程+杭州公开测试点得到杭州咖啡候选及两条真实步行路线，正式行程不变。无状态API通过不等于替用户保存了浏览器行程。
- GUI完整流程在同源本机版本验证：即时接受、新旧状态、停止恢复、取消、接受刷新撤回、雨天双馆接受刷新撤回、手动选点返回助手、390×844布局。生产域名在内置浏览器仍30秒超时，未声称生产GUI截图通过；已调用Codex原生打开固定网址。
- 详细证据与用户三组用例见v13-acceptance.md。真实手机GPS定位精度/移动效果待用户设备验收；允许/拒绝/超时/前后台/不缩放跟随已用受控测试验证。Notion仍404，团队原未提交验收文件保留，未混入本轮提交。


## v14 · 2026-11-30 · 位置衔接与核算入口改进
- 固定网址：https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site，public范围保持。
- 原生部署结果：succeeded；2026-11-30T05:56:52.011948+00:00（本地13:56:52）。
- project：appgprj_6af6aedc4b94819186e2fca30c81c3d5。
- version：appgprj_6af6aedc4b94819186e2fca30c81c3d5~appgver_c2aba8b859948191b6c04bd81d3b77be（14）。
- deployment：appgdep_6b0d101864948191b981cde63b776e1b，env revision 3。
- 发布源码：07a0db2ddd4a2a00406e0171aec0e2fa6ce00628；实施提交a3ba60b、e4c82a4；部署包：.sites-runtime/location-refinement-v14.tar.gz。
- 完整最终回归430项，428通过、2项既有可选跳过；类型、严格规格检查及发布构建通过。真实五分钟过期→更新→接受→刷新读回→撤回的本地同版GUI通过，另有手动点/自然问题/找附近/手机布局检查。
- 发布后真实模型与高德位置查询、四个关键前端源码一致性检查及线上页面加载通过；未把加载冒烟声称为生产完整GUI验收。
- 自验与边界：v14-verification.md；交付用户事项：v14-acceptance.md。真实手机精度/走动后置，用户本轮验收待进行。Notion两个入口仍404，进度与证据已留项目文档；团队原有未跟踪文档未改动。


## v15 · 2026-11-30 · 再次找附近核对位置
- 固定网址：https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site，保持public。
- 结果：succeeded，2026-11-30T06:33:23.314997+00:00（Asia/Shanghai 14:33:23）。
- version：appgprj_6af6aedc4b94819186e2fca30c81c3d5~appgver_8efb424eba688191b1e7d9185d65ddbe（15）。
- deployment：appgdep_6b0d18a59ca081918134778cfdef334e，env revision 3。
- 发布源码：2cf4b476a0aa853c7a76042b14a6f5cb894c21a2；实施提交：6eda745；归档包：.sites-runtime/nearby-position-v15.tar.gz。
- 完整回归435项，433通过2项既有可选跳过；类型/严格规格/发布构建通过。真实模型与高德五轮位置切换/同点重问，本地浏览器改选A→B重复找附近，以及生产同会话A→B重复问均通过；线上五个关键前端文件与源码一致。真实设备更新是受控模拟，不冒充用户手机实测。
- 其他v14反馈按用户认可保留，本次最终验收只需换位置后重复问附近。自验与具体步骤见v15-verification.md。Notion仍404，项目内记录完整，原团队未跟踪文件未改动。
