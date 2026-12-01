from pathlib import Path
from collections import defaultdict,Counter
import hashlib,json,shutil,gzip,difflib
d=Path(__file__).parent;root=d.parent;out=d/'report';out.mkdir(exist_ok=True)
data=d/'core-evidence-ratings'
def read(p):return json.loads(p.read_text())
def write(p,x):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(x)
def js(p,x):write(p,json.dumps(x,ensure_ascii=False,indent=2)+'\n')
def fmt(x):return str(round(x,2)).removesuffix('.0')
def table(x,limit=130):return str(x).replace('\n',' ').replace('|','／')[:limit]
cases=read(d/'core.json');rubrics=read(d/'core-criteria.json');arms=['a1','b1','b2','a2'];groups=[('基础十题',[c['id'] for c in cases[:10]]),('六个场景',[c['id'] for c in cases[10:16]]),('前轮十题',[c['id'] for c in cases[16:]])]
scores={(r['arm'].removeprefix('live-'),r['case'],r['turn']):r for p in data.glob('*.json') for r in [read(p)]}
qindex={(r['id'],r['turn']):r for r in rubrics['questions']}
individual={a:{} for a in arms}
for a in arms:
 for c in cases:
  rs=[scores.get((a,c['id'],j)) for j in range(1,len(c['questions'])+1)]
  if all(rs):individual[a][c['id']]=all(v['passed'] for v in rs)
summary={a:{name:{'pass':sum(individual[a].get(i,False) for i in ids),'graded':sum(i in individual[a] for i in ids),'possible':len(ids)}for name,ids in groups} for a in arms}
complete=len(scores)==sum(len(c['questions']) for c in cases)*4
good=complete and all(summary[a]['基础十题']['pass']>=8 and summary[a]['六个场景']['pass']==6 and summary[a]['前轮十题']['pass']>=8 for a in ('b1','b2'))
target=['Y03','P04','D03','B01'];preserve=['Y01','H01','O02']
for a in ('b1','b2'):
 good=good and all(individual[a].get(i,False) for i in target+preserve)
 good=good and not any(r['state']!='已作答' or r.get('severe') for (tag,i,t),r in scores.items() if tag==a)
status={'complete':complete,'pass':bool(good),'summary':summary,'target_recovery':target,'prior_passes':preserve,'candidate':read(d/'frozen/manifest.json')['B']['sha256']}
js(out/'正式对照/晋级情况.json',status)
manifest=read(d/'frozen/manifest.json')
rows=['# 26 道原题的双轮网页对照','','相同原话、地点、日期和手机视口。A1、A2 是原项目版本，B1、B2 是最终修改版；26 道题中有一道两轮会话，所以每个版本每轮提交 27 次。分数满分 100，按题加权，75 分且任务和事实各至少 3/4 才达标。追问还要通过上下文项；同一题的两条消息都通过才计入该题。','','| 题组 | A1 | B1 | B2 | A2 |','|---|---:|---:|---:|---:|']
for n,ids in groups:rows+=['| '+n+' | '+' | '.join(str(summary[a][n]['pass'])+'/'+str(len(ids)) if summary[a][n]['graded']==len(ids) else '待评分 '+str(summary[a][n]['graded'])+'/'+str(len(ids)) for a in arms)+' |']
rows+=['','旧版与新版每题各两次，进退按通过次数比较。得分上下波动但两次都过的题不算新增成功。离线回放、开发中间版和网页现测分开保存。','','| 原题 | A1 | B1 | B2 | A2 | 通过次数变化 |','|---|---:|---:|---:|---:|---|']
delta=defaultdict(list)
for c in cases:
 id=c['id'];pair=[sum(individual[a].get(id,False) for a in labels) for labels in [('a1','a2'),('b1','b2')]]
 txt='尚未跑齐' if any(id not in individual[a] for a in arms) else ('改善' if pair[1]>pair[0] else '退步' if pair[1]<pair[0] else '持平')+' '+str(pair[0])+'→'+str(pair[1])
 delta[txt.split()[0]].append(id)
 for j,q in enumerate(c['questions'],1):
  s=[scores.get((a,id,j)) for a in arms]
  cells=['['+fmt(v['points'])+(' ✓' if v['passed'] else ' ×')+'](../live/'+a+'/'+id+'.json)' if v else '—' for a,v in zip(arms,s)]
  rows+=['| ['+id+'.'+str(j)+'](逐题工具/'+id+'.md) '+table(q)+' | '+' | '.join(cells)+' | '+txt+' |']
rows+=['','## 每题哪里变了','']
for c in cases:
 id=c['id']
 for j,q in enumerate(c['questions'],1):
  rows+=['**'+id+'.'+str(j)+'　'+q+'**','']
  for a in arms:
   v=scores.get((a,id,j))
   if v:rows+=['- '+a.upper()+' '+fmt(v['points'])+' 分。'+v['finding']+' 依据见'+('人工核查。' if v.get('review') else '匿名评阅记录。')]
  rows+=['']
rows+=['## 评分与核查边界','','独立评阅请求只看匿名正文、原问题与验收量尺、已读材料、地图响应和实际点到的网页。引用的官方价目图片已有视觉逐行读取时，浏览器正文只有团体价不能覆盖原图上的普通票。对页面未写的要求、错把来源内容当成回答、及相同正文却相反评分的情况，另存逐条复评依据。渲染检查采用 390×844 浏览器视口。独立评阅是同一配置的模型，分数依赖量尺；可点击每轮记录复核。']
write(out/'正式对照/26题双轮逐题.md','\n'.join(rows)+'\n')
js(out/'正式对照/六维评分.json',sorted(scores.values(),key=lambda r:(r['case'],r['turn'],r['arm'])))
for a in arms:
 src=d/('live-'+a);dest=out/'live'/a;dest.mkdir(parents=True,exist_ok=True)
 for c in cases:
  id=c['id']
  if not (src/(id+'.complete')).is_file():continue
  for f in src.glob(id+'*'):
   if f.suffix in ('.png','.json') and f.is_file():shutil.copy2(f,dest/f.name)
proof=out/'复现';proof.mkdir(exist_ok=True)
for f in ('core.json','core-criteria.json','browser.mjs','rubric.json','manifest.json'):shutil.copy2(d/'frozen'/f,proof/f)
shutil.copy2(d/'transfer.json',proof/'共用基线.json')
if (d/'all-tests.log').is_file():shutil.copy2(d/'all-tests.log',proof/'工程测试.log')
if (d/'build.log').is_file():shutil.copy2(d/'build.log',proof/'生产构建.log')
diff=[]
for name,h in manifest['B']['files'].items():
 if manifest['A']['files'].get(name)==h:continue
 b=d/'frozen/B'/name;a=d/'frozen/A'/name
 if not name.endswith(('.mjs','.js','.css')):continue
 aa=a.read_text().splitlines(True) if a.is_file() else []
 diff.extend(difflib.unified_diff(aa,b.read_text().splitlines(True),fromfile='a/'+name,tofile='b/'+name))
write(proof/'两个冻结版改动.diff',''.join(diff))
print(json.dumps(status,ensure_ascii=False));print(dict(delta))

