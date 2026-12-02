import {esc} from './ui-controls.js';

export function installationContext({userAgent = '', platform = '', maxTouchPoints = 0, standalone = false, secure = true, embedded = false} = {}) {
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || platform === 'MacIntel' && maxTouchPoints > 1;
  const kind = ios ? 'ios' : /Android/i.test(userAgent) ? 'android' : /Mac/i.test(platform || userAgent) && /Safari/i.test(userAgent) && !/Chrome|Chromium|Edg/i.test(userAgent) ? 'mac-safari' : /Chrome|Chromium|Edg/i.test(userAgent) ? 'desktop' : 'other';
  return {kind, standalone, secure, embedded, inApp:/MicroMessenger|FBAV|Instagram|AlipayClient|\bQQ\//i.test(userAgent)};
}

const guides = [
  ['android', 'Android 手机和平板', '在 Chrome 或 Edge 中打开慢行，点浏览器菜单，选择“安装应用”或“添加到主屏幕”，再按提示确认。其他浏览器的选项和名称可能不同，也可能只添加一个网页快捷方式。'],
  ['ios', 'iPhone 和 iPad', '点浏览器的分享按钮，选择“添加到主屏幕”，再点“添加”。较新的 iOS / iPadOS 也可在支持此功能的 Chrome、Edge 等浏览器中操作；如果没有这个选项，可用 Safari 打开同一网址再试。'],
  ['desktop', 'Windows、Mac 和 Linux · Chrome / Edge', '查看地址栏的安装图标，或打开浏览器菜单。在 Chrome 中可选“投放、保存和分享 → 将网页安装为应用”；Edge 可从“应用”菜单安装。按浏览器提示完成。'],
  ['mac-safari', 'Mac · Safari', '在支持此功能的 Safari 中打开慢行，选择“文件 → 添加到程序坞”，确认名称后添加。系统或浏览器版本较旧、没有此项时，可先添加书签。'],
  ['other', '没有安装选项怎么办？', '不是所有浏览器都支持安装。可以先收藏这个网址；如果希望独立的应用窗口，再用支持安装的 Chrome、Edge 或 Safari 打开。安装应用和添加网页快捷方式的效果可能不同。'],
];

export function installationGuideHTML(context, {url = '', error = ''} = {}) {
  if (context.standalone) return '<div class="install-guide"><h3>当前已在应用中打开</h3><p>可继续使用设备上的慢行图标。安装入口不改变账号或资料保存方式。</p></div>';
  const first = context.kind === 'other' ? 'other' : context.kind;
  return '<div class="install-guide">' + (error ? '<p class="notice" role="alert">'+esc(error)+'</p>' : '') +
    (context.embedded ? '<p class="notice">当前页面在其他网站内嵌打开。请先进入独立页面，再使用浏览器的安装菜单。</p>'+(url?'<a class="secondary" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">在独立页面打开慢行 ↗</a>':'') : '') +
    (context.inApp ? '<p class="notice">当前可能是应用内浏览器。请从应用菜单选择“在浏览器中打开”，或复制网址到系统浏览器后继续。</p>' : '') +
    (!context.secure ? '<p class="notice">当前是普通 HTTP 连接，部分浏览器不会提供应用安装。可先添加书签；需要安装时使用可信的 HTTPS 地址。本机开发的 localhost 连接是例外。</p>' : '') +
    '<p>按你的设备选择。安装选项由浏览器提供，没有弹出安装窗口也可以继续使用网页。</p>' +
    [...guides].sort((a,b)=>(a[0]===first?-1:b[0]===first?1:0)).map(([kind,title,description])=>'<details'+(kind===first?' open':'')+'><summary>'+title+'</summary><p>'+description+'</p></details>').join('') +
    '<p class="small muted">已缓存并保存在这台设备的行程可在离线时查看和编辑；AI、实时地图、路线与天气仍需联网。登录账号的本机修改会在联网后尝试同步。</p></div>';
}

export function createAppInstaller({host = window, agent = navigator, notify, showGuide, onChange = () => {}}) {
  let deferred = null, installed = !!agent.standalone || !!host.matchMedia?.('(display-mode: standalone)').matches, prompting = false;
  const context = () => installationContext({userAgent:agent.userAgent,platform:agent.platform,maxTouchPoints:agent.maxTouchPoints,
    standalone:installed,secure:host.isSecureContext === true,embedded:host.self !== host.top});
  const beforeInstall = event => {event.preventDefault(); deferred = event; onChange();};
  const didInstall = () => {installed = true; deferred = null; notify('慢行已安装到这台设备'); onChange();};
  host.addEventListener('beforeinstallprompt', beforeInstall);
  host.addEventListener('appinstalled', didInstall);
  return {
    get installed() { return installed; },
    async open() {
      if (prompting) return;
      const current = context();
      if (!deferred || installed || current.embedded || !current.secure) {showGuide(current); return;}
      const event = deferred; deferred = null; prompting = true; onChange();
      try {
        await event.prompt();
        const choice = await event.userChoice;
        if (!installed) notify(choice?.outcome === 'accepted' ? '已确认安装，请按浏览器提示完成' : '已取消安装，仍可继续使用网页');
      } catch {
        showGuide(context(), '浏览器未能打开安装窗口。可以按下面的手动步骤继续，或直接使用网页。');
      } finally {prompting = false;}
    },
    dispose() {host.removeEventListener('beforeinstallprompt', beforeInstall); host.removeEventListener('appinstalled', didInstall);},
  };
}
