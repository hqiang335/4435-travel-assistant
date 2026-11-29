"""Render actual per-step traces, linked evidence decisions, click destinations, and raw map traffic."""
from pathlib import Path
from collections import Counter,defaultdict
from datetime import datetime
import json,gzip,statistics,shutil,sys,urllib.parse
w=Path(__file__).parent;exp=w/'frozen';pkg=w/'report';out=pkg/'正式对照';out.mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text())
def lines(p):return [json.loads(line) for line in p.read_text().splitlines() if line.strip()] if p.is_file() else []
def clock(s):return datetime.fromisoformat(s.replace('Z','+00:00')).timestamp() if s else 0
def string(v):return v if isinstance(v,str) else (json.dumps(v,ensure_ascii=False,separators=(',',':')) if v is not None else '')
def cell(v,limit=400):
 s=string(v).replace('|','／').replace('\n',' ')
 return s if len(s)<=limit else s[:limit]+'…'
def nums(counter):return '，'.join(k+' × '+str(v) for k,v in counter.items()) or '无'
def writemd(path,content):path.parent.mkdir(parents=True,exist_ok=True);path.write_text('\n'.join(content)+'\n')
def zipped(path,data):
 path.parent.mkdir(parents=True,exist_ok=True)
 with gzip.open(path,'wt',encoding='utf8') as stream:json.dump(data,stream,ensure_ascii=False)
suite='extension' if '--extension' in sys.argv else 'core'
arms=['ax','bx'] if suite=='extension' else ['a1','b1','b2','a2']
events=lines(w/'live-events.jsonl')
receipts={side:[read(p) for p in (exp/side/'receipts').glob('*.json')] for side in ['A','B']}
wires={side:lines(exp/side/'upstream.jsonl') for side in ['A','B']}
groups={arm:[] for arm in arms};agg={'suite':suite,'runs':{}}
def window(arm,case):
 rows=[e for e in events if e.get('arm','').lower()==arm and e.get('id')==case]
 for j in range(len(rows)-1,-1,-1):
  if rows[j]['stage']=='ui_finish':
   begin=next((e for e in reversed(rows[:j]) if e['stage']=='ui_start'),None)
   if begin:return clock(begin['at']),clock(rows[j]['at'])
 return None
def signature(row):return row.get('path','')+'?'+urllib.parse.urlencode(sorted((row.get('params') or {}).items()))
for case in read(exp/(suite+'.json')):
 id=case['id'];md=['# '+id+' 的网页回复与工具证据','',
  '原问题为「'+case['questions'][0]+'」。行程卡日期 '+case['date']+'。表中空白表示该接口未报告该字段。有截断标记才据此判断；可见文字预览和完整研究回执分列。','']
 raw={}
 for arm in arms:
  rg=w/('live-'+arm);timing=window(arm,id);f=rg/(id+'.json')
  if not f.is_file() or not (rg/(id+'.complete')).is_file() or not timing:continue
  st,et=timing;side=arm[0].upper();rows=read(f)
  for i,row in enumerate(rows,1):
   period_start=st if i==1 else clock(row.get('sent')) or et
   period_end=clock(rows[i].get('sent')) if i<len(rows) and rows[i].get('sent') else et+.000001
   wire=[v for v in wires[side] if period_start<=clock(v.get('sent'))<period_end]
   question=case['questions'][i-1] if i<=len(case['questions']) else row.get('question') or '页面交互异常'
   exact=[v for v in receipts[side] if v.get('question')==question and period_start<=clock(v.get('time'))<period_end]
   key=f'{arm.upper()}.{i}';raw[key]={'question':question,'active_window_unix_s':[period_start,period_end],'upstream':wire,'receipts':exact,'browser':row}
   uses=row.get('usage',{}) or {};sig=Counter(signature(m) for m in wire)
   perf=round(clock(row['settled'])-clock(row['sent']),2) if row.get('sent') and row.get('settled') else None
   groups[arm].append({'id':id,'turn':i,'answered':bool(row.get('text')),'ui_seconds':perf,'backend_seconds':row.get('elapsed_ms',0)/1000 if row.get('elapsed_ms') is not None else None,
      'usage':uses,'map_all_http':len(wire),'same_map_additional':sum(c-1 for c in sig.values()),'map_by_caller':dict(Counter(x.get('caller','未知') for x in wire)),
      'same_map':{s:c for s,c in sig.items() if c>1},'route_steps':len(row.get('trace') or []),'receipts':len(exact),'link_count':len(row.get('destinations') or []),
      'link_reached':sum(bool(v.get('destination')) for v in row.get('destinations') or []),'error':row.get('error')})
   lbase='../../live/'+arm+'/';relraw='../原始证据/'+id+'.json.gz'
   md+=['## '+arm.upper()+' 第 '+str(i)+' 问','',question,'',('[网页手机截图]('+lbase+id+'-'+str(i)+'.png) · ' if (rg/(id+'-'+str(i)+'.png')).is_file() else '')+'[本题网页原始记录]('+lbase+id+'.json) · [各组逐字工具回执]('+relraw+')','']
   md+=['> '+(row.get('text') or row.get('error') or '未收到正文').replace('\n','\n> '),'']
   md+=['提交到落屏 '+(str(perf)+' 秒' if perf is not None else '未取得')+'。模型 '+str(uses.get('model_calls','—'))+' 次，逻辑工具 '+str(uses.get('tool_calls','—'))+' 次，网页 '+str(uses.get('web_calls','—'))+' 次，供应商 '+str(uses.get('supplier_calls','—'))+' 次，含打开地点卡的高德实发 HTTP '+str(len(wire))+' 次。','']
   if wire:
    md+=['| 上游顺序 | 发起入口 | 高德请求及参数 | 实际返回 |','|---:|---|---|---|']
    for n,v in enumerate(wire,1):
     values={k:v[k] for k in ('infocode','status','count','poi_count','paths','transits','error') if k in v}
     md+=[f"| {n} | {cell(v.get('caller'))} | {cell(v.get('path'))} {cell(v.get('params'),900)} | {cell(values)} |"]
    md+=['']
   seq=[]
   for step in row.get('trace') or []:
    if step.get('phase')=='web_evidence':
     action=step.get('operation','网页');inp=step.get('query') or step.get('url') or step.get('entity')
     outp={k:v for k,v in step.items() if k not in ('phase','operation','query','url','entity')}
    elif step.get('tool'):
     action=step['tool'];inp=step.get('input');outp={k:step[k] for k in ('status','milliseconds','output','result','count') if k in step}
    elif step.get('stage')=='visitor_search':
     action='检索攻略或办理来源';inp=step.get('query');outp={'result_count':len(step.get('results',[])),'results':step.get('results')}
    elif step.get('stage')=='visitor_read':
     action='读取候选页面';inp=step.get('url');outp={k:step.get(k) for k in ['id','title','source','original_chars','selected_chars','index_chars','compressed','decision','excerpt']}
    elif step.get('stage')=='visitor_selection':
     action='模型排列来源与用途';inp='原话、地点，以及候选标题/网址/发布者与每条最多310字的相关摘录';outp={k:step.get(k) for k in ['selected','discarded']}
    elif step.get('stage')=='visitor_answer':
     action='成稿选用的证据';inp=step.get('kind');outp=step.get('decisions')
    elif step.get('stage')=='visitor_search':
     action='检索攻略或办理来源';inp=step.get('query');outp={'result_count':len(step.get('results',[])),'results':step.get('results')}
    elif step.get('stage')=='visitor_read':
     action='读取候选页面';inp=step.get('url');outp={k:step.get(k) for k in ['id','title','source','original_chars','selected_chars','index_chars','compressed','decision','excerpt']}
    elif step.get('stage')=='visitor_selection':
     action='模型排列来源与用途';inp='原话、地点，以及候选标题/网址/发布者与每条最多310字的相关摘录';outp={k:step.get(k) for k in ['selected','discarded']}
    elif step.get('stage')=='visitor_answer':
     action='成稿选用的证据';inp=step.get('kind');outp=step.get('decisions')
    elif step.get('stage'):
     action=step['stage'];inp=None;outp={k:v for k,v in step.items() if k not in ('stage','usage')}
    elif step.get('role'):
     action='模型 '+step['role'];inp=step.get('skill');outp={k:step[k] for k in ('model','status','milliseconds','finish_reason') if k in step}
    else:continue
    seq.append((action,inp,outp))
   if seq:
    md+=['<details><summary>逐步查看模型、查询词、工具输入、返回和截断标记（'+str(len(seq))+' 条）</summary>','','| 顺序 | 步骤 | 输入或网址 | 返回与标记 |','|---:|---|---|---|']
    for n,(name,inp,output) in enumerate(seq,1):md+=[f'| {n} | {cell(name)} | {cell(inp,680)} | {cell(output,950)} |']
    md+=['','</details>','']
   if exact:
    for num,receipt in enumerate(exact,1):
     end=receipt.get('final') or {};kept=end.get('kept',[]);dropped=end.get('dropped',[])
     if end:
      md+=['<details><summary>研究完成时保留 '+str(len(kept))+' 条，剔除 '+str(len(dropped))+' 条</summary>','','| 处置 | 对象与字段 | 证据、原因或出处 |','|---|---|---|']
      for v in kept:md+=['| 保留 | '+cell(v.get('entity'))+' '+cell(v.get('field'))+' | '+cell(v.get('value'),190)+' '+cell(v.get('source_ids'),145)+' |']
      for v in dropped:md+=['| 剔除 | '+cell(v.get('entity') or v.get('field') or v.get('source_id'))+' | '+cell(v,225)+' |']
      md+=['','</details>','']
     cat=(receipt.get('catalog') or {}).get('audit',[])
     if cat:
      cnt=Counter(str(v.get('decision'))+' / '+str(v.get('reason')) for v in cat)
      md+=['票目提取裁决合计 '+nums(cnt)+'。逐块文字、票种归属及来源收在本题的原始证据。','']
   elif row.get('evidence'):
    md+=['此轮保留了网页端展示的证据摘要，程序没有发出可与本次输入对应的完整研究回执。可核对网页记录里的 claims、gaps 和 excluded_count。','']
   dests=row.get('destinations') or []
   if dests:
    md+=['<details><summary>实际打开的来源和导航（'+str(len(dests))+' 个）</summary>','','| 入口 | 点击地址 | 实际落点 | 可见文字长度／摘录省略数 |','|---|---|---|---:|']
    for n,v in enumerate(dests,1):
     name=v.get('viewport_image');src=rg/name if name else None;link=''
     if src and src.is_file():
      copied=pkg/'live'/arm/name;copied.parent.mkdir(parents=True,exist_ok=True)
      if not copied.is_file() or copied.stat().st_size!=src.stat().st_size:shutil.copy2(src,copied)
      link=' [落地截图]('+lbase+name+')'
     md+=['| '+cell(v.get('origin'))+' | '+cell(v.get('href'),340)+' | '+cell(v.get('title') or v.get('error') or v.get('destination') or '无标题',160)+link+' | '+str(v.get('visible_length','—'))+'／'+str(v.get('omitted_chars','—'))+' |']
    md+=['','</details>','']
   originals=row.get('provider_citations') or []
   if originals:md+=['供应商原文按钮 '+ '，'.join(str(v.get('provider') or '原文')+' '+('已展开' if v.get('opened') else '未打开') for v in originals)+'。','']
 if raw:
  zipped(out/'原始证据'/(id+'.json.gz'),raw);writemd(out/'逐题工具'/(id+'.md'),md)
for arm,records in groups.items():
 counters=Counter();roles=Counter()
 for row in records:
  for key in ('model_calls','tool_calls','provider_calls','web_calls','supplier_calls'):counters[key]+=row['usage'].get(key,0)
  for key in ('map_all_http','same_map_additional','link_count','link_reached'):counters[key]+=row[key]
  roles.update(row['map_by_caller'])
 agg['runs'][arm]={'turns':records,'totals':dict(counters),'map_by_caller':dict(roles)}
(out/(suite+'-工具统计.json')).write_text(json.dumps(agg,ensure_ascii=False,indent=2)+'\n')
print({arm:len(r) for arm,r in groups.items()})
