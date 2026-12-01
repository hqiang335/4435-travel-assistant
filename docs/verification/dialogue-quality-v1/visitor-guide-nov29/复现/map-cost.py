from pathlib import Path
from collections import Counter
import gzip,json,sys
p=Path(__file__).parent;doc=p/'report/正式对照';d=json.loads((doc/'core-工具统计.json').read_text());arms=['a1','b1','b2','a2']
def cell(items):return '、'.join(f'{k} {v}' for k,v in items if v)
def stat(suite,keys):
 n=Counter()
 for arm in keys:n.update(suite['runs'][arm]['totals'])
 return n
old=stat(d,['a1','a2']);new=stat(d,['b1','b2'])
lines=['# 重复高德调用的位置与变化','',f'基础、场景、前轮留出题每版共54次提问。旧版实发 {old["map_all_http"]} 次，新版 {new["map_all_http"]} 次。同一问、相同接口和全部查询参数的额外请求分别为 {old["same_map_additional"]} 与 {new["same_map_additional"]} 次。外部供应商内部调用不可见，只计应用直接发给高德的流量。','',
'| 流量发起处 | 旧第一轮 | 新第一轮 | 新第二轮 | 旧第二轮 |','|---|---:|---:|---:|---:|']
for caller in sorted(set(k for arm in arms for k in d['runs'][arm]['map_by_caller'])):
 lines+=['| \x60'+caller+'\x60 | '+' | '.join(str(d['runs'][a]['map_by_caller'].get(caller,0)) for a in arms)+' |']
lines+=['','## 每次提交','', '按相同场景的交互窗口关联了选地点、自动摘要、详情、发问。相同地点但坐标、终点、出行日期或交通方式不同，仍需分别查。窗口里不同目的的请求与命中缓存的逻辑工具均有明细。','',
'| 问题 | 旧第一轮实发／重复 | 新第一轮 | 新第二轮 | 旧第二轮 |','|---|---:|---:|---:|---:|']
for row in d['runs']['a1']['turns']:
 id,turn=row['id'],row['turn']
 fields=[]
 for a in arms:
  v=next(v for v in d['runs'][a]['turns'] if (v['id'],v['turn'])==(id,turn))
  fields.append(str(v['map_all_http'])+'／'+str(v['same_map_additional']))
 lines+=['| ['+id+'.'+str(turn)+'](逐题工具/'+id+'.md) | '+' | '.join(fields)+' |']
lines+=['','## 重复的是哪个接口','','| 接口 | 旧第一轮 | 新第一轮 | 新第二轮 | 旧第二轮 |','|---|---:|---:|---:|---:|']
dup={}
for a in arms:
 dup[a]=Counter()
 for row in d['runs'][a]['turns']:
  for sig,count in row['same_map'].items():dup[a][sig.split('?')[0]]+=count-1
for end in sorted(set().union(*(dup[a] for a in arms))):
 lines+=['| \x60'+end+'\x60 | '+' | '.join(str(dup[a][end]) for a in arms)+' |']
lines+=['','首屏搜索并选地点仍有成本。先前同一个 POI 的详情被自动摘要、详情面板和对话分别读取；同一会话内已有成功详情时可以复用。三个不同路线端点间的路程，或用户改了出发站后的接驳，会独立向高德验证。[完整数据](core-工具统计.json)']
(doc/'高德实际消耗.md').write_text('\n'.join(lines)+'\n')
