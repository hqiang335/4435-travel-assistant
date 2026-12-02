import {esc} from './ui-controls.js';
import {isModelScopeApp} from './studio-hosting.js';

const identityKey = 'manxing-last-account-v1';
const empty = {mode: 'unavailable', user: null};

export function accountSyncView(status = {}) {
  const states = {
    synced:['已同步','行程、已发送的对话和保存的偏好已同步。另一台设备需打开同一网址，登录同一账号。'],
    syncing:['正在同步','本机更改已保存，正在与账号交换最新资料。'],
    pending:['等待同步','本机更改已保存，连接可用时会继续同步。'],
    offline:['暂时离线','这台设备的修改已保留。恢复网络后会自动补传。'],
    error:['同步未完成',status.message || '资料仍保留在这台设备，可重新同步。'],
    conflict:['有多端修改需要核对',status.message || '两台设备同时修改了资料，已保留副本。'],
    'signed-out':['登录已过期','这台设备的资料仍保留。重新登录后可继续同步。'],
  };
  const [title, detail] = states[status.state] || ['等待连接',status.message || '连接账号服务后可继续同步。'];
  return {title,detail,conflict:status.state==='conflict',retry:['error','pending'].includes(status.state),relogin:status.state==='signed-out'};
}

function remember(session) {
  try {
    if (session.user) localStorage.setItem(identityKey, JSON.stringify({mode: session.mode, user: session.user}));
    else localStorage.removeItem(identityKey);
  } catch { /* Guest access also works with blocked browser storage. */ }
}
function cached() {
  try { return JSON.parse(localStorage.getItem(identityKey)); } catch { return null; }
}

export async function loadAccountSession() {
  try {
    const response = await fetch('/api/account/session', {credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(4500)});
    if (!response.ok) throw Error();
    const session = await response.json();
    if (!['local','sites'].includes(session.mode)) throw Error();
    remember(session);
    return session;
  } catch {
    const last = cached();
    return {...(last?.user?.id ? last : empty), disconnected:true};
  }
}

export function watchAccount(session, onChanged) {
  window.addEventListener('storage', event => {
    if (event.key !== identityKey || (cached()?.user?.id || null) === (session.user?.id || null)) return;
    onChanged();
  });
  let checking = false;
  async function recheck() {
    if (checking || !navigator.onLine || document.hidden) return;
    checking = true;
    try {
      const next = await loadAccountSession();
      if (!next.disconnected && (next.mode !== session.mode || next.user?.id !== session.user?.id || session.disconnected)) onChanged();
    } finally { checking = false; }
  }
  window.addEventListener('focus', recheck);
  window.addEventListener('online', recheck);
  document.addEventListener('visibilitychange', recheck);
}

export function accountControls(session, workspace, {modal, toast}) {
  const visitor = !session.user;
  const statusText = () => session.disconnected && !workspace.status?.message ? '等待联网' : workspace.status?.message || '正在同步';
  const button = '<button type="button" class="account-entry" data-account-open></button>';
  function update() {
    const view = accountSyncView(workspace.status);
    for (const el of document.querySelectorAll('[data-account-open]')) {
      el.textContent = visitor ? '登录' : '我的账号';
      el.title = visitor ? '登录并同步行程' : statusText();
      el.setAttribute('aria-label', visitor ? '登录账号' : '我的账号，' + statusText());
      el.dataset.sync = visitor ? 'guest' : workspace.status?.state || 'pending';
    }
    for (const el of document.querySelectorAll('[data-account-status]')) el.textContent = view.title;
    for (const el of document.querySelectorAll('[data-account-detail]')) el.textContent = view.detail;
    for (const el of document.querySelectorAll('[data-account-conflict]')) el.hidden = !view.conflict;
    for (const el of document.querySelectorAll('[data-account-ack]')) el.hidden = !view.conflict;
    for (const el of document.querySelectorAll('[data-account-sync]')) {el.hidden = !view.retry; el.disabled = el.getAttribute('aria-busy')==='true';}
    for (const el of document.querySelectorAll('[data-account-relogin]')) el.hidden = !view.relogin;
    const dot = document.querySelector('.save-dot');
    if (!visitor && dot && !dot.classList.contains('failed')) dot.title = statusText();
  }
  function show(mode='login') {
    if (!visitor) {
      const logout = session.mode === 'sites' ? '<a class="text-btn" target="_top" data-account-logout href="/signout-with-chatgpt?return_to=%2F">退出登录</a>'
        : '<button type="button" class="text-btn" data-account-logout>退出登录</button>';
      modal('我的账号', '<div class="account-panel signed-in-account"><div class="account-identity"><strong class="account-name">' + esc(session.user.name) + '</strong></div>' +
        '<section class="account-sync" aria-labelledby="account-sync-title"><h3 id="account-sync-title" class="account-status" data-account-status role="status"></h3><p data-account-detail></p><button type="button" class="secondary" data-account-sync hidden>重新同步</button><button type="button" class="secondary" data-account-retry data-account-relogin hidden>重新登录</button></section>' +
        '<section class="account-conflict" data-account-conflict hidden><h3>保留的副本在哪里？</h3><p>云端版本和这台设备的修改都已保留。行程副本在顶部旅行列表，对话副本在助手的“历史”里，名称带“本机修改副本”。</p><p>核对后可以关闭此提醒，不会删除任何副本。</p><button type="button" class="secondary" data-account-ack hidden>关闭同步提醒</button></section>' +
        '<details class="account-import"><summary>带入游客资料</summary><p>如果你在这台浏览器未登录时已经做过行程，可把这些行程、对话和偏好带入当前账号。只检查当前网址，游客原件会保留，已带入的相同资料不会重复创建。</p><button type="button" class="secondary" data-account-import>检查并带入</button><p class="account-import-result" data-account-import-result role="status"></p></details>' +
        '<div class="account-signout">'+logout+'</div></div>');
      update();
      return;
    }
    if (session.mode === 'sites') {
      modal('登录慢行', '<div class="account-panel"><p>登录后，可以在另一台设备上继续行程和对话。</p><a class="primary" target="_top" href="/signin-with-chatgpt?return_to=%2F">使用 ChatGPT 登录</a></div>');
      return;
    }
    if (session.mode !== 'local') {
      modal('账号连接', '<div class="account-panel"><p>暂时无法连接账号服务。恢复连接后可以登录。</p><button class="secondary" data-account-retry>重试连接</button></div>');
      return;
    }
    if (window.self !== window.top && !isModelScopeApp(window.location)) {
      modal('登录慢行', '<div class="account-panel"><a class="primary" href="/?account=login" target="_blank" rel="noopener">在独立页面登录</a></div>');
      return;
    }
    const creating = mode === 'register';
    modal(creating ? '创建慢行账号' : '登录慢行', `<form class="account-panel" id="account-form" data-mode="${mode}">
      <label class="field">邮箱<input type="${creating ? 'email' : 'text'}" name="${creating ? 'email' : 'identifier'}" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" required></label>
      <label class="field">密码<input type="password" name="password" required minlength="10" maxlength="128" autocomplete="${creating ? 'new-password' : 'current-password'}" ${creating ? 'placeholder="至少 10 位"' : ''}></label>
      <p class="form-feedback small" role="status"></p>
      <div class="account-actions"><button type="submit" class="primary">${creating ? '创建账号' : '登录'}</button><button type="button" class="text-btn" data-account-mode="${creating ? 'login' : 'register'}">${creating ? '已有账号，去登录' : '创建账号'}</button></div></form>`);
  }
  async function post(route, body) {
    const result = await fetch('/api/account/' + route, {method:'POST', credentials:'same-origin', cache:'no-store',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
    const data = await result.json();
    if (!result.ok) throw Error(data.error || '账号服务暂时不可用');
    return data;
  }
  function feedback(text) {
    const element = document.querySelector('#modal .form-feedback');
    if (element) element.textContent = text;
    else toast(text);
  }
  document.addEventListener('submit', async e => {
    const form = e.target;
    if (form.id !== 'account-form') return;
    e.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const mode = form.dataset.mode;
      const data = await post(mode, Object.fromEntries(new FormData(form)));
      const confirmed = await loadAccountSession();
      if (!data.user?.id || confirmed.disconnected || confirmed.user?.id !== data.user.id) {
        if (mode === 'register') show('login');
        const reason = confirmed.disconnected ? '暂时无法确认登录状态，请恢复连接再登录。' : '浏览器未能保留登录状态，请允许此站点使用 Cookie 后重新登录。';
        feedback((mode === 'register' ? '账号已创建。' : '') + reason);
        return;
      }
      location.reload();
    } catch (error) { feedback(error.message); submit.disabled = false; }
  });
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-account-open],[data-account-mode],[data-account-import],[data-account-logout],[data-account-retry],[data-account-ack],[data-account-sync]');
    if (!el) return;
    if (el.hasAttribute('data-account-open')) { show(); return; }
    if (el.dataset.accountMode) { show(el.dataset.accountMode); return; }
    if (el.hasAttribute('data-account-retry')) { location.reload(); return; }
    e.preventDefault();
    if (el.getAttribute('aria-busy')==='true') return;
    el.setAttribute('aria-busy','true');
    try {
      if (el.hasAttribute('data-account-sync')) {
        el.disabled = true; await workspace.sync(); update(); return;
      }
      if (el.hasAttribute('data-account-ack')) {
        await workspace.acknowledgeConflicts(); update(); return;
      }
      if (el.hasAttribute('data-account-import')) {
        const result = await workspace.importGuest();
        const message = (result.count ? '已带入 ' + result.count + ' 份游客资料。' : '暂无新的游客资料可带入。') +
          (result?.ok === false ? '资料已保留在本机，恢复连接后继续同步。' : '');
        const note = document.querySelector('#modal[open] [data-account-import-result]');
        if (note) note.textContent = message; else toast(message);
        update(); return;
      }
      await workspace.sync(); // Pending data stays in its owner's local partition even if this final attempt fails.
      if (session.mode === 'sites') { window.top.location.href = el.href; return; }
      await post('logout',{});
      remember(empty); location.reload();
    } catch (error) { feedback(error.message || '连接失败，请重试'); }
    finally { el.removeAttribute('aria-busy'); if(el.hasAttribute('data-account-sync'))update(); }
  });
  return {button, update, show};
}
