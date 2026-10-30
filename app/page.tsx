'use client';
import { useEffect } from 'react';
export default function Home() {
  useEffect(() => {
    if (document.getElementById('manxing-script')) return;
    const script = document.createElement('script');
    script.id = 'manxing-script'; script.type = 'module'; script.src = '/demo/app.js';
    document.body.appendChild(script);
  }, []);
  return <><div id="app"><p style={{padding:24}}>正在打开你的旅行工作台…</p></div><div id="toast" role="status" aria-live="polite"/><dialog id="modal"/></>;
}
