import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppInstaller, installationContext, installationGuideHTML} from '../public/demo/app-install.js';
import {accountSyncView} from '../public/demo/account-ui.js';

function browser({standalone = false, secure = true, embedded = false} = {}) {
  const host = new EventTarget(); host.isSecureContext = secure; host.matchMedia = () => ({matches:standalone});
  host.self = host; host.top = embedded ? {} : host;
  const agent = {userAgent:'Chrome/150.0',platform:'Win32'}, notices = [], guides = [];
  const installer = createAppInstaller({host,agent,notify:s=>notices.push(s),showGuide:(...args)=>guides.push(args)});
  return {host,agent,notices,guides,installer};
}
function promptEvent({outcome = 'accepted', prompt} = {}) {
  const event = new Event('beforeinstallprompt',{cancelable:true});let calls = 0;
  event.prompt = prompt || (async()=>{calls++;});event.userChoice = Promise.resolve({outcome});
  return {event,calls:()=>calls};
}

test('native install waits for browser completion, consumes the prompt once, and never installs twice', async()=>{
  const b = browser(), p = promptEvent();b.host.dispatchEvent(p.event);
  assert.equal(p.event.defaultPrevented,true);
  await b.installer.open();assert.equal(p.calls(),1);
  assert.equal(b.installer.installed,false);assert.match(b.notices[0],/确认安装/);
  await b.installer.open();assert.equal(p.calls(),1);assert.equal(b.guides.length,1);
  b.host.dispatchEvent(new Event('appinstalled'));
  assert.equal(b.installer.installed,true);assert.match(b.notices.at(-1),/已安装/);
  await b.installer.open();assert.equal(b.guides.at(-1)[0].standalone,true);
  b.installer.dispose();
});

test('dismissal and a failed browser prompt remain recoverable and never report installation success', async()=>{
  const cancelled = browser(), p = promptEvent({outcome:'dismissed'});cancelled.host.dispatchEvent(p.event);
  await cancelled.installer.open();assert.equal(cancelled.installer.installed,false);
  assert.match(cancelled.notices[0],/取消/);assert.ok(cancelled.notices.every(s=>!s.includes('已安装')));
  const failed = browser();failed.host.dispatchEvent(promptEvent({prompt:async()=>{throw Error('not allowed');}}).event);
  await failed.installer.open();assert.equal(failed.installer.installed,false);assert.equal(failed.notices.length,0);
  assert.match(failed.guides[0][1],/手动步骤/);
  await failed.installer.open();assert.equal(failed.guides.length,2);
});

test('double activation shares one pending prompt while installed embedded and HTTP contexts use guidance', async()=>{
  const b = browser();let release, count = 0;
  const event = promptEvent().event;event.prompt=()=>{count++;return new Promise(resolve=>{release=resolve;});};
  b.host.dispatchEvent(event);const first=b.installer.open();await b.installer.open();assert.equal(count,1);
  release();await first;
  for(const options of [{standalone:true},{secure:false},{embedded:true}]){
    const state = browser(options), p = promptEvent();state.host.dispatchEvent(p.event);
    await state.installer.open();assert.equal(p.calls(),0);assert.equal(state.guides.length,1);
  }
});

test('iPad desktop mode and non-Apple platforms get useful ordered fallback guidance without forcing Safari',()=>{
  const cases = [
    [{userAgent:'Mozilla Android 15 Chrome/150.0',platform:'Linux'},'android'],
    [{userAgent:'Mozilla iPhone CriOS/150.0 Mobile Safari/604.1',platform:'iPhone'},'ios'],
    [{userAgent:'Mozilla Macintosh Version/18.0 Safari/605.1',platform:'MacIntel',maxTouchPoints:5},'ios'],
    [{userAgent:'Mozilla Macintosh Version/18.0 Safari/605.1',platform:'MacIntel'},'mac-safari'],
    [{userAgent:'Mozilla Windows Chrome/150.0 Edg/150.0',platform:'Win32'},'desktop'],
    [{userAgent:'Mozilla Windows Firefox/150.0',platform:'Win32'},'other'],
  ];
  for(const [input,kind] of cases){
    const context=installationContext(input);assert.equal(context.kind,kind);
    const html=installationGuideHTML(context);
    assert.ok(html.includes('Android'));assert.ok(html.includes('iPhone'));assert.ok(html.includes('Windows'));
    const firstTitle=html.match(/<details open><summary>(.*?)<\/summary>/)?.[1];
    assert.ok(firstTitle);if(kind==='android')assert.match(firstTitle,/Android/);
  }
  const inApp=installationContext({userAgent:'Mozilla iPhone MicroMessenger/8',embedded:true,secure:false});
  const html=installationGuideHTML(inApp,{url:'https://example.test/?a=1&b=2',error:'<unsafe>'});
  assert.match(html,/独立页面/);assert.match(html,/HTTP/);assert.match(html,/应用内浏览器/);
  assert.ok(!html.includes('<unsafe>'));assert.match(html,/a=1&amp;b=2/);
});

test('account presentation limits conflict dismissal to real conflicts and exposes recoverable sync failures',()=>{
  for(const state of ['synced','syncing','pending','offline','error','signed-out'])
    assert.equal(accountSyncView({state}).conflict,false);
  const conflict=accountSyncView({state:'conflict',message:'两个版本已保留'});
  assert.equal(conflict.conflict,true);assert.match(conflict.detail,/保留/);
  const failed=accountSyncView({state:'error',message:'暂时无法连接'});
  assert.equal(failed.retry,true);assert.equal(failed.detail,'暂时无法连接');assert.ok(!failed.title.includes('已同步'));
  assert.equal(accountSyncView({state:'synced'}).retry,false);
  assert.match(accountSyncView({state:'offline'}).detail,/本机|这台设备/);
  assert.equal(accountSyncView({state:'signed-out'}).relogin,true);
});
