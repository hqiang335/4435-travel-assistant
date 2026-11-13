const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const conversations = new Map(); // Session memory only: never copied into trips, shares or offline storage.
const href = s => { try { const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
const link = (label, url) => href(url) ? `<a href="${esc(href(url))}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : esc(label);
export function placeContentHTML(record, date = '') {
  if (!record?.content) return '';
  const c = record.content;
  const phones = String(record.phone || '').split(/[;,；]/).map(p => p.trim()).filter(p => /^[+\d][\d\s()-]{4,30}$/.test(p)).slice(0, 3);
  const sourceLinks = ids => ids.map(id => c.sources.find(s => s.id === id)).filter(Boolean).map(s => link(s.label, s.url)).join(' · ');
  return `<section class="detail-section"><h3>地点概况</h3><p>${esc(c.summary?.text || '此地点尚未取得经核验的简介，可查看官方入口或继续询问。')}</p>${c.summary ? `<p class="source-note">${sourceLinks(c.summary.source_ids)} · 核验于 ${esc(c.verified_at)}</p>` : ''}
    <p>${phones.length ? phones.map(p => `<a class="place-phone" href="tel:${esc(p.replace(/[^+\d]/g, ''))}">拨打 ${esc(p)}</a>`).join(' · ') : '联系电话：高德未提供'}</p>
    ${record.average_spend !== null && record.average_spend !== undefined ? `<p>${/餐饮|餐厅|火锅/.test(record.category || '') ? '高德参考人均' : '高德参考消费（单位待原站确认）'}：¥${esc(record.average_spend)}，不是门票或已付款。</p>` : ''}
    <p class="source-note">评分来自高德地图，${c.rating.scale_max}分制${c.rating.count === null ? '，评价数量未提供' : ''}。开放时间为来源资料，访问日及临时变更请核对原站。</p></section>
    <section class="detail-section"><h3>出发前须知</h3>${c.facts.length ? c.facts.map(f => `<div class="place-fact"><strong>${esc(f.topic)}</strong><p>${esc(f.text)}</p><small>${sourceLinks(f.source_ids)}</small></div>`).join('') : '<p>此地点尚未取得经核验的官方须知。</p>'}
    <p class="source-note">${esc(c.freshness || '没有证据的规则保持未知。')}${c.verified_at ? ' 核验于 ' + esc(c.verified_at) : ''}</p>
    <details class="kept"><summary>尚待核实的资料</summary>${c.missing.map(m => `<p>${esc(m)}</p>`).join('')}</details></section>
    <section class="detail-section"><h3>评分与评论</h3><p>高德评分：${esc(record.rating ?? '未提供')} / 5</p><p class="source-note">${esc(c.reviews.message)}</p></section>
    <section class="detail-section"><h3>打开方式</h3><div class="place-open-links">${c.external_links.map(l => `<div>${link(l.label, l.url)}<small>${esc(l.hint)}</small></div>`).join('')}</div></section>
    <section id="place-assistant" class="detail-section" aria-label="询问当前地点"><h3>问问这个地方</h3><p class="source-note">围绕当前地点查资料并回答；本次对话不会修改行程。</p>
      <label class="field">访问日期<input name="visit-date" type="date" value="${esc(date)}" aria-label="地点问答访问日期"></label>
      <div class="place-questions">${c.questions.map(q => `<button type="button" class="secondary" data-place-question="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="place-chat" aria-live="polite"></div><p class="place-chat-status" role="status"></p>
      <form class="place-question-form"><label class="field">继续问<input name="question" maxlength="1000" placeholder="例如：需要提前准备什么？" required autocomplete="off"></label><button class="primary" type="submit">发送</button></form>
      <button type="button" class="text-btn" data-clear-chat>清空本次对话</button>
    </section>`;
}

export function mountPlaceAssistant(root, { city, providerId }) {
  if (!root || root.dataset.bound) return;
  root.dataset.bound = 'true';
  const date = root.querySelector('[name="visit-date"]'), form = root.querySelector('form'), chat = root.querySelector('.place-chat'), status = root.querySelector('.place-chat-status');
  let controller, busy = false;
  const key = () => [city, providerId, date.value].join('|');
  const session = () => {
    const k = key();
    if (!conversations.has(k)) { if (conversations.size >= 20) conversations.delete(conversations.keys().next().value); conversations.set(k, []); }
    return conversations.get(k);
  };
  function render() {
    chat.replaceChildren();
    for (const message of session()) {
      const item = document.createElement('div'); item.className = 'place-chat-message ' + message.role;
      const label = document.createElement('strong'); label.textContent = message.role === 'user' ? '你' : '地点助手';
      const text = document.createElement('p');
      const parts = message.content.split(/(\[[a-z][a-z0-9-]+\])/g);
      for (const part of parts) {
        const source = message.sources?.find(s => `[${s.id}]` === part);
        if (source && href(source.url)) {
          const a = document.createElement('a'); a.href = href(source.url); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `〔${source.label}〕`; text.append(a);
        } else text.append(document.createTextNode(part));
      }
      item.append(label, text);
      if (message.sources?.length) {
        const sources = document.createElement('details'), title = document.createElement('summary'); title.textContent = '本次查询的来源'; sources.append(title);
        for (const s of message.sources) if (href(s.url)) {
          const a = document.createElement('a'); a.href = href(s.url); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `${s.label}${s.checked_at ? ' · 核验/查询 ' + s.checked_at.slice(0, 10) : ''}`; sources.append(a, document.createElement('br'));
        }
        item.append(sources);
      }
      chat.append(item);
    }
  }
  const setBusy = value => { busy = value; root.querySelectorAll('button,input').forEach(el => { el.disabled = value; }); };
  async function ask(question) {
    if (busy || !question.trim() || !root.isConnected) return;
    const currentKey = key(), messages = session(), history = messages.slice(-6).map(({ role, content }) => ({ role, content }));
    controller = new AbortController();
    const abort = () => controller.abort();
    const dialog = root.closest('dialog'); dialog?.addEventListener('close', abort, { once: true });
    setBusy(true); status.textContent = '正在查询资料并回答…';
    try {
      const response = await fetch('/api/places/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', signal: controller.signal,
        body: JSON.stringify({ city, provider_id: providerId, visit_date: date.value || null, question: question.trim(), history }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw Error(result.message || '问答暂时不可用，请重试');
      if (result.place?.provider_id !== providerId || result.visit_date !== (date.value || null)) throw Error('回答与当前地点或日期不一致，请重试');
      if (!root.isConnected || currentKey !== key()) return;
      messages.push({ role: 'user', content: question.trim() }, { role: 'assistant', content: result.answer, sources: result.sources });
      if (messages.length > 12) messages.splice(0, messages.length - 12);
      form.elements.question.value = ''; render(); status.textContent = '回答已完成 · 当前行程未改变';
    } catch (error) { if (!controller.signal.aborted && root.isConnected) status.textContent = error.message || '问答失败，可重试；原计划保留'; }
    finally { dialog?.removeEventListener('close', abort); setBusy(false); }
  }
  root.addEventListener('click', event => {
    const preset = event.target.closest('[data-place-question]');
    if (preset) void ask(preset.dataset.placeQuestion);
    if (event.target.closest('[data-clear-chat]') && !busy) { conversations.delete(key()); render(); status.textContent = ''; }
  });
  date.addEventListener('change', () => { render(); status.textContent = '已切换访问日期'; });
  form.addEventListener('submit', event => { event.preventDefault(); void ask(form.elements.question.value); });
  render();
}
