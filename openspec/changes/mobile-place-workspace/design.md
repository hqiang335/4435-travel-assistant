# Design

## Context
首轮修复统一480px手机工作台；用户现在明确需要原生桌面宽屏体验。保留已有墨绿、暖白、系统字体和行程语义，不重写框架、不迁移存档、不改变Agent编排。

## Layout and interaction
- 断点960px。桌面全宽：72px页头、88px导航栏、360px左侧行程、右侧380–440px详情/会话，中部地图可用。手机全屏：底部导航和行程面板，详情底部展开，聊天独立覆盖。切换面板不改变地图画布尺寸。
- 常规表单正文使用flex-basis:auto，内容撑高，上限内滚动；保留上一轮WebKit修复。
- 手机聊天高度直接采用visualViewport.height、top采用offsetTop，不再与可能被iOS平移的app-shell求交。底层app不可见且inert，不泄露地图；聊天自身三段固定区加一个可滚动消息区。键盘变化不应用动画。
- 气泡使用pointer capture、8px拖动阈值、边界夹取和贴边，保存边与纵向比例；普通点击打开，拖动不触发打开。箭头键移动、Home复位。手机56px图标入口，桌面含文字。
- 开启面板200–240ms ease-out，关闭160ms，展开使用位置过渡；高频流式回答不重复播放。仅transform/opacity，prefers-reduced-motion下关闭。
- 临时POI标记与行程编号标记分离。关闭详情、空白点击清临时标记并取消未完成选择；空白不再隐式附近搜索。热点和行程标记仍可点选。

## Real starter itinerary
入口展示“成都两日慢游”，选择出发日期。预设只保存可核验的高德ID和游览安排；创建时读取每个真实POI详情并校验城市、身份和坐标，成功后一次性建立新Trip。人民公园/鹤鸣茶社、太古里/方所展示父子层次，其他为独立站点。费用和预订为空，交通调用现有路线服务。任一关键地点失败即提示重试，不写入半成品，也不以模拟数据替代。旧演示可继续读取，但不再从产品入口生成新演示。

## Verification and rollout
Chrome 320/390/430/768/1024/1440视口；原生WKWebView窄屏、表单和聊天可见视口缩小/平移；真实POI和路线API；拖动/点击/关闭/草稿/刷新；减少动态效果。截图审查地图和叠层，明确模拟键盘与真机边界。通过后发布同一Sites，更新PR46与Notion，不自动合并。

## Skills applied
frontend-design与ui-ux-pro-max用于保留产品风格并调整信息层级；Impeccable adapt用于结构重排；web-animation-design用于状态过渡；web-design-guidelines用于触控/焦点/溢出审查；agent-browser用于实际页面检查。技能来源固定commit记录于验证目录。
