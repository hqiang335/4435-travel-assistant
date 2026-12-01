from pathlib import Path
import json,hashlib,subprocess
import freeze_series as f
d=f.here
decision=f.load(d/'report/正式对照/晋级情况.json')
assert decision.get('complete') and decision.get('pass') and decision.get('duplicate_map_gate') is True,'未达到既有晋级条件'
assert decision['candidate']==f.load(d/'frozen/manifest.json')['B']['sha256']
path=d/'sealed-new/questions.json';assert f.hashf(path)==f.load(d/'sealed-new/seal.json')['sha256']
run=['node',str(d/'browser.mjs'),'--playwright',f.pw,'--browser-executable',f.chrome,'--viewport','mobile','--jobs','1','--url','http://127.0.0.1:4340','--cases','all','--suite',str(path),'--out',str(d/'blind-new')]
subprocess.run(run,check=True)
subprocess.run(['node','--env-file=.env.local',str(d/'score-real.mjs'),'--new'],check=True)

