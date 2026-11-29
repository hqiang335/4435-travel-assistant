from pathlib import Path
import os,shutil,subprocess,json
import freeze_series as f
d=f.here;dir=d/'high-control';B=d/'frozen/B';dst=dir/'H';(dst/'receipts').mkdir(parents=True,exist_ok=True)
for n in ['lib','public','services','node_modules','package.json','package-lock.json']:
 if not(dst/n).exists():(dst/n).symlink_to(B/n,(B/n).is_dir())
(dst/'scripts').mkdir(exist_ok=True)
for n in ('preview.mjs','preview-local.mjs'):shutil.copy2(B/'scripts'/n,dst/'scripts'/n)
assert f.fingerprint(dst)==f.load(d/'frozen/manifest.json')['B']
assert not any(s.startswith('DEEPSEEK_REASONING_EFFORT=') for s in (Path.cwd()/'.env.local').read_text().splitlines())
os.environ['DEEPSEEK_REASONING_EFFORT']='high'
f.store(dir/'config.json',{'model':'deepseek-flash','reasoning':'high','root_hash':f.fingerprint(dst)['sha256'],'cases':['P02','P04'],'notes':'只在这个测试服务进程改变推理档，端到端探索，未纳入正式对照。'})
p=f.preview(dir,'H',4433)
try:
 subprocess.run(['node',str(d/'browser.mjs'),'--playwright',f.pw,'--browser-executable',f.chrome,'--viewport','mobile','--jobs','1','--url','http://127.0.0.1:4433','--cases','P02,P04','--suite',str(d/'core.json'),'--out',str(dir/'ui')],check=True)
finally:p.terminate();p.wait(timeout=8)

