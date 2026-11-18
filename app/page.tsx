'use client';
import { useEffect } from 'react';
export default function Home() {
  useEffect(() => {
    if (document.getElementById('manxing-script')) return;
    const script = document.createElement('script');
    script.id = 'manxing-script'; script.type = 'module'; script.src = '/demo/app.js';
    document.body.appendChild(script);
  }, []);
  return <><div id="app"><p style={{padding:24}}>正在打开你的旅行工作台…</p></div><div id="toast" role="status" aria-live="polite"/><dialog id="modal"/><dialog id="photo-viewer" aria-label="查看地点照片"><button type="button" data-action="photo-close" aria-label="关闭照片">关闭 ✕</button><img alt=""/></dialog></>;
}
