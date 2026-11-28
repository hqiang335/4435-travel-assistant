本轮已完成开发与自验，v12已发布；最新结果见acceptance.md、release.md和verification.md。用户正式验收待进行。

已于用户要求后恢复。本文件保留暂停时的历史记录；最新结果以acceptance.md和release.md为准。

# 暂停接续记录（2026-11-28）
用户要求：token即将耗尽，先暂停，重置后由用户叫继续。当前不要继续开发或发布。

## 工作区
- integration/manxing，分支 codex/integrated-workbench，基线561972f。改动未提交，全部保留。
- 本轮变更 openspec/changes/conversation-local-adjustment，前7项已勾选；验收与发布3项待收尾。
- 保留原有未跟踪 docs/verification/assistant-interaction-reliability/followup-acceptance-2026-11-19.md，非本轮文件，不要顺带提交。

## 已实现
模型主导多站局部草案、连续修订、范围/固定项校验、真实路线、签名原子接受；预览区分主动修改与后续时刻变化。请求内去重、22轮/自动最终回答接续、完整工具消息、阶段检查点持久化、网络/限流重试和阶段诊断。保留完整正式Trip和近期对话。
交通保留旧成功结果后台更新，刷新失败保留同键结果并可重试，同版本刷新合并；旧结果不能授权新保存。
偏好各类其他输入500字，七类兴趣与新增口味，长自由字段按需工具读取。候选过滤公交/设施、父子关系和重复ID。
聊天及详情图库放大、切换、返回恢复焦点和位置。整段保持天数改期，真实账目日期金额保留、旧预览失效、移除演示工具分组。

## 真实验收证据
- .sites-runtime/local-live.json/log：首次双停留联合预览→介绍不改→只修订一项→取消，4轮通过。
- .sites-runtime/local-replace-live.json 与 local-replace-verified.log：两站替换为文殊院+成都博物馆→只介绍→只将博物馆换青羊宫保留文殊院→API接受，完整通过。
- .sites-runtime/local-conflict.json/log：南京固定博物院/13:30车票/30分钟缓冲，新增玄武湖2小时冲突；用户选择20分钟后重算仍晚7分钟，保护条件保持，仅展示实际景区卡。
- .sites-runtime/local-preferences-live.json/log：杭州首次按偏好双类推荐，一次完成，6次模型调用，无用户重试。
- 浏览器已实测：改期保存刷新读回；偏好其他保存；双站预览→看照片介绍→仅恢复一站时长→接受→刷新读回人民公园45/宽窄60→一次撤回60/60；图片返回聊天scrollTop 1602保持；详情2张照片前后切换；桌面刷新中仍显示旧交通耗时且最后完成；地图4站一致。
- 截图 accepted-preview.jpg、gallery.jpg、traffic-refresh.jpg 已在本目录。浏览器viewport已reset，CUA活动已完成。

## 自验发现并修正
1. compact假设content.summary是字符串，实际上人工资料summary是{text,source_ids}，造成成都博物馆等整批检索失败；已兼容并加回归。
2. 模型把只保留停留/交通误填为整站keep；已明确schema含义，核算前可修正无效草案，不消耗唯一真实核算机会，加回归。
3. Reviewer只见正式Trip与本轮一句，误拒绝保留旧草案另一项修改；已传历史、旧草案、本轮patch与地点映射，并更新reviewer规则2.1.0。修复后真实双替换全流程通过。

## 检查状态
- 上一轮全量407项，405通过/2可选跳过；新增2项回归后，定向36项通过。
- 暂停前启动最新全量：.sites-runtime/local-final-tests.log（读取末尾确认结果，不要盲目重跑）；tsc .sites-runtime/local-final-types.log 已完成；规格严格验证 .sites-runtime/local-spec-validation.log 已完成。
- 最后轻微改动：请求体上限96k→512k以保留大Trip上下文；模型提示多站查新点先存草案、中文影响标签。这些已包含最新全量检查。

## 尚待完成
确认最后全量结果；检查最终diff与必要回归；整理真实验收报告及用户验收清单；勾验收任务；提交本轮代码（不含上面旧文件）；同步A的publication checkout、build/package、更新既有Site；上线冒烟。Notion E03/执行清单此前读取404，记录同步限制，不要声称已同步。
尚未发布，本轮所有改动仍仅在本地。固定线上仍v11。

## 发布信息
A固定站 https://manxing-travel-workbench-jchen.rarecherry8.chatgpt.site
project_id appgprj_6af6aedc4b94819186e2fca30c81c3d5，public，不改变audience。
publication checkout C:/Users/13380/Documents/ChatGPT/Interactive AI/publication/manxing-workbench
已在编辑前用Sites source helper打开：commit_sha b5aa5bc731f37b14ed03c2949ede473be859e133（v11）。helper输入source应包含该project_id、checkout_path和commit_sha。
Sites skill C:/Users/13380/.codex/plugins/cache/openai-curated-remote/sites/1.1.7/skills/sites/SKILL.md。使用绝对路径site-workflow.mjs，stdin传credential+source+commands+archivePath。凭据只在会话内存，继续时重新取得，禁止写文件或打印。不要碰B站。不要GitHub push。
node_modules为junction，勿递归删除。原D盘checkout保持不动。代理http://127.0.0.1:7890；真实脚本node --use-env-proxy。密钥在.env.local，不打印。

暂停时已确认：最新全量存在失败，末尾为 tests 对 skillVersion 的旧断言仍期待 travel-skills/2.0.0，而实现已升级2.1.0。尚未修改测试；继续时先读取完整 local-final-tests.log，核对是否还有其他失败，再修复并验证。
