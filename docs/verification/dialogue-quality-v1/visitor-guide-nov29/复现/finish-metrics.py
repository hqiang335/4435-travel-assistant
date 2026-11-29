from pathlib import Path
import json,shutil,statistics
from collections import defaultdict
d=Path(__file__).parent;out=d/'report';core=out/'正式对照'
def read(p):return json.loads(p.read_text())
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def median(series):return round(statistics.median(series),1) if series else None
s=read(core/'core-工具统计.json')['runs'];g=read(core/'晋级情况.json');a=['a1','b1','b2','a2'];counts=[];med=[]
for tag in a:
 x=s[tag]['turns'];counts.append(sum(v['answered'] for v in x));med.append(median([r['ui_seconds'] for r in x if r['ui_seconds'] is not None]))
dup={a:s[a]['totals'].get('same_map_additional',0) for a in a};complete=all(len(s[k]['turns'])==27 for k in a)
g['duplicate_map_gate']=complete and dup['b1']+dup['b2']<=dup['a1']+dup['a2'];g['map_repeat_by_arm']=dup
g['pass']=g['pass'] and g['duplicate_map_gate'];g['complete']=complete and g['complete'];g['median_elapsed_s']=dict(zip(a,med));g['answered_submissions']=dict(zip(a,counts))
save(core/'晋级情况.json',g)
def rating(rec):
 val=defaultdict(list)
 for v in rec:val[v['arm'].split('-')[-1],v['case']].append(v['passed'])
 return {k:all(v) for k,v in val.items()}
rs=read(core/'六维评分.json');allx=rating(rs)
delta={k:[] for k in ['改善','退步','持平']}
for c in read(d/'core.json'):
 id=c['id'];o=sum(allx.get((a,id),False) for a in ['a1','a2']);n=sum(allx.get((a,id),False) for a in ['b1','b2']);delta['改善' if n>o else '退步' if n<o else '持平'].append([id,o,n])
g['changes']=delta;g['final_misses']={a:[c['id'] for c in read(d/'core.json') if not allx.get((a,c['id']),False)] for a in ['b1','b2']}
save(core/'晋级情况.json',g)
p=core/'26题双轮逐题.md';p.write_text(p.read_text()+'\n真实网页收到正文的次数，按 A1、B1、B2、A2 依次为 '+ '、'.join(str(v)+'/27' for v in counts)+'。同序成功/失败均保留的网页送出至完成时间中位数为 '+ '、'.join(str(v)+' 秒' for v in med)+'。每轮诊断里的后台时间与网页等待时间分开列。\n\n[实际高德用量与重复请求](高德实际消耗.md) · [逐题判定和晋级条件](晋级情况.json)\n')
print(json.dumps({k:g[k] for k in ['complete','pass','summary','duplicate_map_gate','median_elapsed_s','answered_submissions','changes','final_misses']},ensure_ascii=False))

