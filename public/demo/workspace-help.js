import {button, esc, icon} from './ui-controls.js';

export function moreMenuHTML({installed = false} = {}) {
  const actions = [
    ['share', '分享行程快照', '只读行程，不含私人对话、预算和账目', 'arrow'],
    ['export', '下载行程备份', '保存这份行程与账目的 JSON 文件', 'wallet'],
    ...(!installed ? [['install', '安装或添加快捷方式', '从桌面或主屏幕快速打开慢行', 'plus']] : []),
    ['help', '使用帮助', '从旅行想法到保存行程，遇到问题也能查', 'info'],
  ];
  return '<div class="workspace-tools">' + actions.map(([action, label, description, symbol]) =>
    button(action, label, icon(symbol) + '<span><strong>' + label + '</strong><small>' + description + '</small></span>' + icon('chevron'), 'workspace-tool')).join('') + '</div>';
}

export function workspaceHelpHTML({city, historyLimit}) {
  return `<div class="workspace-help">
    <section><h3>先聊想法，再决定是否保存</h3>
      <ol class="help-steps"><li><strong>告诉助手你想怎么玩</strong><p>例如：“在${esc(city)}轻松逛一天，想看公园和老街，先给一版建议。”可先在助手的“偏好”里补充兴趣、口味和节奏。</p></li>
      <li><strong>草案可以继续讨论</strong><p>讨论时间表还没有写入行程。选好路线后说“按这版排进今天”，助手会核对地点、交通和固定安排，生成调整预览。</p></li>
      <li><strong>看完预览，再接受</strong><p>点“接受并更新行程”后才保存。回到“今日”或“地图”核对；“今日”标题旁的撤销、重做可恢复最近 ${historyLimit} 次行程编辑。</p></li></ol>
      ${button('help-go', '打开旅行助手', icon('sparkle') + ' 打开旅行助手', 'primary', 'assistant')}
    </section>
    <details open><summary>自己加地点、改时间、查交通</summary><div class="help-detail"><p>在“地点”搜索并打开详情，选择“排入行程”。住宿和餐馆也能先存为当天备选。</p><p>在“今日”点时间修改安排，点锁图标固定预约；点路段可切换步行、骑行、公交地铁或驾车。修改日期在日期栏旁，切换和新建旅行在顶部旅行名称里。</p>${button('help-go', '去地点页搜索', '去地点页搜索', 'secondary', 'places')}</div></details>
    <details><summary>“附近”按哪里找？</summary><div class="help-detail"><p>说出景点名，例如“推荐宽窄巷子附近的川菜馆”，就按这个地点查询。要找你本人附近的地方，点助手里的“找附近”，再使用设备位置或在地图选点；不必为了查看景点附近而提供自己的位置。</p><p>路线、天气和实时资料需要联网。没有查到费用、营业时间或余票时，待确认提示不代表已经开放或可以购买。</p></div></details>
    <details><summary>记账和预算怎么算？</summary><div class="help-detail"><p>在“费用”点“记一笔”，填整笔实际支出，再选分摊人。两人均摊 100 元，我的实付计 50 元。</p><p>整趟个人预算和每人每餐餐标独立设置；留空是未设置，不会默认 600 元。旧预算需确认。进度只算已记账的个人份额，预计费用另列；超支会提醒，仍可保存行程。</p>${button('help-go', '查看费用与预算', '查看费用与预算', 'secondary', 'cost')}</div></details>
    <details><summary>保存、账号同步和分享</summary><div class="help-detail"><p>游客资料保存在当前浏览器和网址；换端口、换浏览器或清除网站数据，都可能看不到原来的游客记录。</p><p>登录同一网址的同一账号，行程、已发送对话和保存的偏好会自动同步。未登录时留下的资料可在“我的账号”展开“带入游客资料”；原件保留。同步失败先查看账号页的原因，离线修改联网后会补传。</p><p>两端同时修改时会保留副本：行程在顶部旅行列表，对话在助手“历史”里。关闭同步提醒不会删副本。</p><p>分享只读快照会去掉私人账目和预算，接收者可复制行程；已经发出的链接无法撤回。“下载行程备份”含这份行程的账目，请自己保管。安装桌面入口不会跨网站迁移账号或资料。</p></div></details>
  </div>`;
}
