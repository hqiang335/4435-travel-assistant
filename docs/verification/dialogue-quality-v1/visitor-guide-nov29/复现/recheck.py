"""A written finding is attached only to a manually inspected UI response. Retain the original ratings."""
from pathlib import Path
import json,re,sys,hashlib,shutil
d=Path(__file__).parent
def read(p):return json.loads(p.read_text())
def write(p,x):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n')
def sig(v):return re.sub(r'\[\d+\]|\s+','',v.get('text') or v.get('error') or '')
def save(group='core'):
 folder=d/(group+'-evidence-ratings');raw=d/(group+'-initial-ratings');raw.mkdir(exist_ok=True)
 memo=d/(group+'-manual.json');notes=read(memo) if memo.exists() else {}
 for p in list(folder.glob('*.json')):
  r=read(p)
  if not (raw/p.name).exists():shutil.copy2(p,raw/p.name)
  r=read(raw/p.name)
  key=r['arm']+' '+r['case']+'.'+str(r['turn'])
  record=notes.get(key)
  if not record:continue
  row=read(d/r['arm']/(r['case']+'.json'))[r['turn']-1]
  assert hashlib.sha256(sig(row).encode()).hexdigest()==record['answer_sha256'],key
  points=round(sum(a*b/4 for a,b in zip(record['dims'],r['weights'])),2)
  hard=record.get('severe',False);passed=r['state']=='已作答' and points>=75 and record['dims'][0]>=3 and record['dims'][1]>=3 and (r['turn']==1 or record['dims'][2]>=3)and not hard
  r.update(dimensions=record['dims'],points=points,passed=passed,severe=hard,finding=record['why'],review='逐段人工复核',original_judge=read(raw/p.name)['points'])
  write(p,r)
def attach(group,arm,findings):
 f=d/(group+'-manual.json');old=read(f) if f.exists() else {}
 for line in findings.strip().splitlines():
  key,dims,why=line.strip().split('|',2);id,turn=key.split('.')
  row=read(d/arm/(id+'.json'))[int(turn)-1]
  old[arm+' '+key]=dict(dims=[int(v) for v in dims[:6]],severe='!' in dims,why=why,answer_sha256=hashlib.sha256(sig(row).encode()).hexdigest())
 write(f,old)
if __name__=='__main__':save(sys.argv[1] if len(sys.argv)>1 else 'core')

