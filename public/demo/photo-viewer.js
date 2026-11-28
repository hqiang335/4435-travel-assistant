export function installPhotoViewer(){
  let dialog=null,photos=[],index=0,opener=null,returnPane=null,returnOwner=null,returnTop=0;
  const finish=()=>{dialog?.close();dialog?.remove();dialog=null;const pane=returnPane?.isConnected?returnPane:returnOwner?.querySelector('.chat-scroll');if(pane)pane.scrollTop=returnTop;if(opener?.isConnected)opener.focus({preventScroll:true});};
  const show=()=>{const img=dialog.querySelector('img');img.src=photos[index].url;img.alt=photos[index].title||opener?.getAttribute('aria-label')||'地点照片';dialog.querySelector('[data-count]').textContent=(index+1)+' / '+photos.length;for(const b of dialog.querySelectorAll('[data-step]'))b.disabled=photos.length<2;};
  document.addEventListener('click',ev=>{
    const button=ev.target.closest?.('[data-photo-gallery],.assistant-photos button');if(!button)return;
    let list;try{list=JSON.parse((button.closest('[data-photo-gallery]')||button).dataset.photoGallery||'[]');}catch{return;}
    photos=list.filter(p=>{try{return new URL(p.url).protocol==='https:';}catch{return false;}});if(!photos.length)return;
    ev.preventDefault();ev.stopImmediatePropagation();opener=button;returnPane=opener.closest('.chat-scroll');returnOwner=opener.closest('.travel-chat');returnTop=returnPane?.scrollTop||0;index=Math.min(Number(button.dataset.photoIndex)||0,photos.length-1);
    dialog=document.createElement('dialog');dialog.className='travel-photo-viewer';dialog.setAttribute('aria-label','查看地点照片');
    dialog.innerHTML='<header><span data-count></span><button type="button" data-close>返回</button></header><img alt="" referrerpolicy="no-referrer"><p data-photo-error hidden>照片暂时无法加载，可以切换或返回。</p><footer><button type="button" data-step="-1">上一张</button><button type="button" data-step="1">下一张</button></footer>';
    dialog.querySelector('[data-close]').onclick=finish;dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
    dialog.querySelector('img').onerror=()=>{if(dialog)dialog.querySelector('[data-photo-error]').hidden=false;};
    for(const b of dialog.querySelectorAll('[data-step]'))b.onclick=()=>{index=(index+Number(b.dataset.step)+photos.length)%photos.length;dialog.querySelector('[data-photo-error]').hidden=true;show();};
    dialog.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();index=(index+(e.key==='ArrowLeft'?-1:1)+photos.length)%photos.length;show();}});
    document.body.append(dialog);show();dialog.showModal();
  },true);
}
