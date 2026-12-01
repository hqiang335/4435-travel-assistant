"""Run a single serial UI experiment. Only a positive real POI check can start a freeze."""
from pathlib import Path
from datetime import datetime,timezone,timedelta
import os,json,sys,time,hashlib,subprocess,shutil,urllib.request
here=Path(__file__).resolve().parent
root=Path.cwd()
def now():return datetime.now(timezone.utc).isoformat()
def store(path,data):path.write_text(json.dumps(data,ensure_ascii=False,indent=2))
def append(path,data):
 with path.open('a') as f:f.write(json.dumps(data,ensure_ascii=False)+'\n')
def event(stage,**info):append(here/'live-events.jsonl',dict(at=now(),stage=stage,**info))
def load(path):return json.loads(path.read_text())
def hashf(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def probe(target=None):
 try:
  cmd=['node',str(here/'health.mjs')]
  if target:
   target_file=here/'current-provider-probe.json';store(target_file,{'path':target['path'],'params':target.get('params',{})});cmd=['node',str(here/'service-health.mjs'),str(target_file)]
  r=subprocess.run(cmd,cwd=root,timeout=15,capture_output=True,text=True,check=True)
  v=json.loads(r.stdout)
 except (OSError,subprocess.SubprocessError,ValueError) as e:v=dict(checked_at=now(),positive=False,status='error',error=type(e).__name__)
 append(here/'health.jsonl',v)
 return v
def latest():return json.loads((here/'health.jsonl').read_text().splitlines()[-1])
def wait_free(first=False,target=None):
 if first:
  # Initial read-only provider probe is already running in the same work session.
  while not latest().get('positive'):time.sleep(20)
  return latest()
 while True:
  cur=latest()
  age=(datetime.now(timezone.utc)-datetime.fromisoformat(cur['checked_at'].replace('Z','+00:00'))).total_seconds()
  if age<600:time.sleep(min(60,600-age));continue
  current=probe(target)
  if current.get('positive'):return current
def fingerprint(rootdir):
 files=[rootdir/'package.json',rootdir/'package-lock.json',rootdir/'scripts/preview.mjs',rootdir/'scripts/preview-local.mjs']
 for section in ('lib','public','services'):
  files.extend(p for p in (rootdir/section).rglob('*') if p.is_file() and 'node_modules' not in p.parts and not p.name.startswith('.') and ' 2.' not in p.name)
 content={str(p.relative_to(rootdir)):hashf(p) for p in sorted(set(files)) if p.is_file()}
 total=hashlib.sha256(json.dumps(content,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
 return dict(sha256=total,files=content)
def freeze(health):
 exp=here/'frozen'
 if (exp/'manifest.json').exists():return exp
 inputs=load(here/'core.json')
 upcoming=min(q['date'] for q in inputs)
 if upcoming<=datetime.now(timezone(timedelta(hours=8))).date().isoformat():
  event('refresh_future_sale_date_before_freeze',old_date=upcoming);raise SystemExit(2)
 # Source snapshots and common evaluator remain independent of the working checkout after this point.
 exp.mkdir(exist_ok=True)
 for label,name in [('A','base'),('B','edit')]:
  src=here/name;dest=exp/label;dest.mkdir(exist_ok=True)
  (dest/'scripts').mkdir(exist_ok=True);(dest/'receipts').mkdir(exist_ok=True)
  for folder in ('lib','public'):shutil.copytree(src/folder,dest/folder,dirs_exist_ok=True)
  for script in ('preview-local.mjs','preview.mjs'):shutil.copy2(src/'scripts'/script,dest/'scripts'/script)
  shutil.copy2(src/'package.json',dest/'package.json');shutil.copy2(root/'package-lock.json',dest/'package-lock.json')
  shutil.copytree(root/'services',dest/'services',dirs_exist_ok=True,ignore=shutil.ignore_patterns('node_modules','.DS_Store'))
  for modules,target in [(root/'node_modules',dest/'node_modules'),(root/'services/flyai-bridge/node_modules',dest/'services/flyai-bridge/node_modules')]:
   if modules.exists() and not target.exists():target.symlink_to(modules,target_is_directory=True)
 for name in ('core.json','extension.json','core-criteria.json','extension-criteria.json','browser.mjs'):shutil.copy2(here/name,exp/name)
 shutil.copy2(root/'docs/verification/dialogue-quality-v1/rubric.json',exp/'rubric.json')
 allowed=('LLM_PROVIDER','DEEPSEEK_MODEL','QWEN_MODEL','DEEPSEEK_REASONING_EFFORT')
 config={key:os.environ[key] for key in allowed if os.environ.get(key)}
 for text in (root/'.env.local').read_text().splitlines():
  if '=' in text:
   name,value=text.split('=',1)
   if name.strip() in allowed:config[name.strip()]=value.strip().strip('"').strip("'")
 models={}
 script="import {modelConfig} from './lib/assistant-model.mjs';const c=modelConfig(JSON.parse(process.argv[1]));console.log(JSON.stringify({provider:c.provider,model:c.model,reasoning:c.reasoning}));"
 for label in ('A','B'):
  actual=subprocess.run(['node','--input-type=module','-e',script,json.dumps(config)],cwd=exp/label,text=True,check=True,capture_output=True)
  models[label]=json.loads(actual.stdout)
 browser_version=load(Path(pw).parent/'package.json')['version']
 manifest=dict(frozen_at=now(),readiness=health,timezone='Asia/Shanghai',config=config,effective_models=models,local_calendar={'enabled':True,'playwright':browser_version,'browser':'installed Chrome, same reader and permissions on both arms'},
  model_effort=config.get('DEEPSEEK_REASONING_EFFORT','off'),baseline='original working checkout at start of task',
  order=['A1','B1','B2','A2'],A=fingerprint(exp/'A'),B=fingerprint(exp/'B'),
  evaluation={name:hashf(exp/name) for name in ['core.json','extension.json','core-criteria.json','extension-criteria.json','browser.mjs','rubric.json']})
 store(exp/'manifest.json',manifest);event('frozen',A=manifest['A']['sha256'],B=manifest['B']['sha256'])
 return exp
def guard(exp):
 f=load(exp/'manifest.json')
 assert all(fingerprint(exp/k)['sha256']==f[k]['sha256'] for k in 'AB')
 assert all(hashf(exp/p)==h for p,h in f['evaluation'].items())
def preview(exp,label,port):
 out=(exp/(label+'-preview.log')).open('a')
 env=os.environ.copy();env.pop('NODE_OPTIONS',None);env.pop('MAP_AUDIT_LOG',None)
 env['PLAYWRIGHT_MODULE_PATH']=pw
 process=subprocess.Popen(['node','scripts/preview.mjs','--port',str(port)],env=env,cwd=exp/label,stdout=out,stderr=out)
 for attempt in range(30):
  if process.poll() is not None:raise RuntimeError('Preview failed '+label)
  try:
   with urllib.request.urlopen('http://127.0.0.1:'+str(port)+'/',timeout=1) as res:
    if res.status==200:return process
  except OSError:time.sleep(0.4)
 raise RuntimeError('Preview startup timed out')
pw='/Users/q/.codex/skills/huashu-design/node_modules/playwright/index.mjs'
chrome='/Users/q/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell'
def limited(rows):
 return any(e.get('code')=='PROVIDER_DAILY_QUOTA' for x in rows for e in x.get('ui_map',[])) or any(str(e.get('infocode')) in ('10044','10003') for x in rows for e in x.get('trace',[]))
def browse_with_heartbeat(args,out,path):
 log=out/'browser.log'
 with log.open('a') as logger,subprocess.Popen(args,stdout=logger,stderr=logger) as process:
  changes=None;last_tick=time.monotonic()
  while process.poll() is None:
   state=tuple((f.stat().st_mtime_ns,f.stat().st_size) if f.exists() else None for f in (log,path))
   if state!=changes:changes=state;last_tick=time.monotonic()
   if time.monotonic()-last_tick>245:
    process.terminate()
    try:process.wait(6)
    except subprocess.TimeoutExpired:process.kill();process.wait(6)
    return 'browser_idle_timeout'
   time.sleep(1)
  return 'browser_process_exit' if process.returncode else None
def preserve_attempt(out,case_id):
 incident=out/'interruptions'/str(time.time_ns());incident.mkdir(parents=True)
 for artifact in out.glob(case_id+'*'):
  if artifact.is_file():shutil.move(str(artifact),str(incident/artifact.name))
 return str(incident.relative_to(out))
def run_all(exp,arm,port,suite):
 cases=load(exp/(suite+'.json'));out=here/('live-'+arm.lower());out.mkdir(exist_ok=True)
 for case in cases:
  path=out/(case['id']+'.json');flag=out/(case['id']+'.complete')
  if flag.exists():continue
  attempts=0
  while True:
   if case['date']<=datetime.now(timezone(timedelta(hours=8))).date().isoformat():
    event('visit_date_expired_regroup_before_running_more',arm=arm,id=case['id']);raise SystemExit(2)
   upstream=exp/arm[0]/'upstream.jsonl';offset=upstream.stat().st_size if upstream.is_file() else 0
   guard(exp);attempts+=1;event('ui_start',arm=arm,id=case['id'],attempt=attempts)
   args=['node',str(exp/'browser.mjs'),'--playwright',pw,'--browser-executable',chrome,'--viewport','mobile','--jobs','1','--url','http://127.0.0.1:'+str(port),'--cases',case['id'],'--suite',str(exp/(suite+'.json')),'--out',str(out)]
   browser_error=browse_with_heartbeat(args,out,path)
   rows=load(path) if path.is_file() else []
   bad=not rows or len(rows)!=len(case['questions']) or any(r.get('error') for r in rows)
   # A1/A2 group rate & daily errors in the UI. Verify the service before attributing.
   observed=[]
   if upstream.exists():
    with upstream.open('rb') as log:
     log.seek(offset)
     for line in log:
      try:observed.append(json.loads(line))
      except ValueError:continue
   target=next((v for v in observed if str(v.get('infocode')) in ['10044','10003']),None)
   gated=target or limited(rows)
   if not gated and bad and any(m.get('status')==429 for x in rows for m in x.get('ui_map',[])):
    fallback=probe();gated=not fallback.get('positive')
   if gated:
    preserve_attempt(out,case['id'])
    if target:
     append(here/'health.jsonl',dict(checked_at=target.get('received',now()),positive=False,status='0',infocode=target['infocode'],path=target['path'],query=target.get('params',{}),reported_by='actual_ui_request'))
    event('quota_pause',arm=arm,id=case['id'],path=target['path'] if target else None)
    wait_free(target=target);event('quota_recovered',arm=arm,id=case['id']);continue
   platform_crash=next((r.get('error') for r in rows if r.get('stage')=='browser_interaction' and any(c in str(r.get('error')).lower() for c in ['has been closed','target crashed','err_connection_reset','target page, context or browser has been closed'])),None)
   if (browser_error or platform_crash) and attempts==1:
    saved=preserve_attempt(out,case['id']);event('browser_retry',arm=arm,id=case['id'],reason=browser_error or platform_crash,saved=saved);continue
   if not rows:
    rows=[dict(case=case['id'],error=browser_error or 'browser_returned_no_record',stage='browser_interaction')];store(path,rows)
   elif browser_error:
    for row in rows:
     if row.get('links_complete') is False:row['link_observation_interrupted']=browser_error
    store(path,rows)
   flag.write_text(now());event('ui_finish',arm=arm,id=case['id'],turns=len(rows),errors=[r.get('error') for r in rows if r.get('error')]);break
 guard(exp)
def main():
 extension='--extension' in sys.argv
 if extension and not (here/'release-gate.json').is_file():raise SystemExit('Explicit reviewed stability gate required')
 if extension and not load(here/'release-gate.json').get('pass'):raise SystemExit('Stability gate failed')
 if (here/'frozen/manifest.json').exists():exp=here/'frozen'
 else:
  event('awaiting_positive_poi');exp=freeze(wait_free(first=True))
 guard(exp);processes=[]
 try:
  for side,port in [('A',4350),('B',4351)]:processes.append(preview(exp,side,port))
  arms=['AX','BX'] if extension else ['A1','B1','B2','A2']
  for arm in arms:run_all(exp,arm,4350 if arm.startswith('A') else 4351,'extension' if extension else 'core')
  event('extension_complete' if extension else 'core_collected_review_required')
 finally:
  for process in processes:process.terminate()
  for process in processes:
   try:process.wait(5)
   except subprocess.TimeoutExpired:process.kill()
if __name__=='__main__':main()
