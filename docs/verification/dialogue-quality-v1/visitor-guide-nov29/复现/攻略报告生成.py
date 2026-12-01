from pathlib import Path
from collections import Counter
from datetime import datetime
import json,shutil,gzip
d=Path(__file__).parent
report=d/'report'; dest=report/'景区攻略';dest.mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text())
def cell(item,n=180):
 val=item if isinstance(item,str) else json.dumps(item,ensure_ascii=False,separators=(',',':'))
 return val.replace('\n',' ').replace('|','／')[:n]
def md(name,rows):(dest/name).write_text('\n'.join(rows)+'\n')
suites=read(d/'guides.json')
labels=[('原版','guide-reference'),('新版','guide-final')]
rated={(r['arm'],r['case'],r['turn']):r for f in (d/'guide-evidence-ratings').glob('*.json') for r in [read(f)]}
guides=['# 六类景区网页实测','','同一套问题覆盖度假区、山岳、苏州园林、历史博物馆、成都老街和城市湖区。长隆在同一个对话中追问两次，其他案例各自新建行程。行程卡设为 12 月 1 日，询问一般攻略时按原话作答。原版与新版都从实际手机视口进入地点聊天并点击资料来源，新版从用户可打开的 4340 地址提交。','','| 地点与问题 | 原版首次答复 | 新版首次答复 |','|---|---|---|']
cols=['模型','工具','网页','供应商','地图'];keys=['model_calls','tool_calls','web_calls','supplier_calls','provider_calls']
for c in suites:
 id=c['id'];body=['# '+c['name']+'的真实网页对照','','查询从'+c['city']+'的地点详情进入。图为 390 × 844 的 Chromium 手机视口。',''];orig={};comp={}
 for label,sub in labels:
  path=d/sub/(id+'.json')
  if not path.exists():continue
  rows=read(path);archive=dest/label;archive.mkdir(exist_ok=True)
  with gzip.open(archive/(id+'.json.gz'),'wt',encoding='utf8') as g:json.dump(rows,g,ensure_ascii=False)
  for i,r in enumerate(rows,1):
   if i>len(c['questions']):continue
   rating=rated.get((sub,id,i));vote=(str(rating['points']).removesuffix('.0')+' 分，'+('达标' if rating['passed'] else '未达标')) if rating else '待评'
   q=c['questions'][i-1];(orig if label=='原版' else comp)[i]=(vote,cell(r.get('text') or r.get('error') or '',82))
   pic=id+'-'+str(i)+'.png';src=d/sub/pic
   if src.exists():shutil.copy2(src,archive/pic)
   body+=['## '+label+'第 '+str(i)+' 问','','**'+q+'**','','[网页截图]('+label+'/'+pic+') · [完整查询与点击记录]('+label+'/'+id+'.json.gz)','',
          (r.get('text') or r.get('error') or '未返回正文'),'']
   if rating:body+=['评分 '+vote+'。'+rating['finding']+'。','']
   u=r.get('usage') or {};body+=['后台调用 '+ '、'.join(k+' '+str(u.get(key,'未记录'))+' 次' for k,key in zip(cols,keys))+'。路由 '+str(r.get('route') or '无')+'。客户端另外记录 '+str(len(r.get('ui_map') or []))+' 个地图相关响应。逻辑工具调用与供应商或网页转发存在包含关系。','']
   if r.get('suppliers'):
    body+=['| 渠道 | 结果 | 尝试 |','|---|---|---:|']
    for sup in r['suppliers']:body+=['| '+str(sup.get('provider'))+' | '+str(sup.get('status'))+' '+str(sup.get('code') or '')+' | '+str(sup.get('requests'))+' |']
    body+=['']
   body+=['| 执行记录 | 输入、返回、取舍 |','|---|---|']
   for step in r.get('trace') or []:
    stage=step.get('stage')
    if stage=='visitor_search':
     body+=['| 搜索 | '+cell(step['query'])+'，返回 '+str(len(step['results']))+' 条。'+cell('、'.join(s.get('id','')+' '+s.get('title','') for s in step['results']),540)+' |']
    elif stage=='visitor_selection':
     body+=['| 选页 | '+cell(step.get('selected'),550)+' |']
     for rej in step.get('discarded',[]):body+=['| 未打开 '+cell(rej.get('id'))+' | '+cell(rej.get('title'))+'，'+cell(rej.get('reason'))+' |']
    elif stage=='visitor_read':body+=['| 读取 '+step['id']+' | '+cell(step['title'])+'，正文或索引 '+step['source']+'，输入 '+str(step['original_chars'])+' 字、选段 '+str(step['selected_chars'])+' 字。'+cell(step.get('excerpt',''),115)+' |']
    elif stage=='visitor_answer':body+=['| 正文引用 | '+cell(step.get('decisions'),520)+' |']
    elif step.get('phase')=='web_evidence':
     body+=['| '+cell(step.get('operation') or '网页检索')+' | '+cell({k:v for k,v in step.items() if k not in ['phase','operation','event']},450)+' |']
    elif step.get('tool'):body+=['| '+cell(step['tool'])+' | '+cell(step.get('input'))+'；'+cell(step.get('status'))+' |']
    elif step.get('role'):body+=['| 模型 '+cell(step['role'])+' | '+cell(step.get('status'))+'，'+str(step.get('milliseconds','—'))+' 毫秒 |']
   body+=['','| 浏览器点击 | 实际着陆 |','|---|---|']
   for v in r.get('destinations') or []:
    if not v.get('href'):continue
    body+=['| [来源]('+v['href']+') | '+cell(v.get('title') or v.get('error') or v.get('destination') or '未验证',135)+' |']
   body+=['']
 for i,q in enumerate(c['questions'],1):
  old=orig.get(i,('未测',''));new=comp.get(i,('未测',''));guides+=['| ['+c['name']+']('+id+'.md)　'+q+' | '+old[0]+'。'+old[1]+' | '+new[0]+'。'+new[1]+' |']
 md(id+'.md',body)
guides+=['','“参考起价”只证明平台产品页展示。游玩体验允许用有出处的攻略和供应商原文。园区的完整数量另核城市与类别；个别网页会跳登录、App 或验证码，实际结果记录在每题明细。浏览器截取的网页可见文字另列保存长度，只作验收材料。']
md('六类景区.md',guides)

