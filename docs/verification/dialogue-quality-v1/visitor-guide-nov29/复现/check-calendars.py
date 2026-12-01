"""Replay explicit mainland calendar date/weekday assertions in final visible answers, without routing, modifying or judging the responses."""
from datetime import date,datetime
from pathlib import Path
import json,re,shutil
d=Path(__file__).parent
out=d/'report/后续验证'
days='一二三四五六日'
absolute=re.compile(r'(?:(?P<year>20\d{2})[年-])?(?P<month>1[0-2]|0?[1-9])[月-](?P<day>3[01]|[12]\d|0?[1-9])(?:日|号)?\s*(?:[（(]\s*)?(?:恰逢|正好是|是|为|逢|正逢|即|当天是)?\s*(?:星期|周|礼拜)(?P<weekday>[一二三四五六日天])')
samples=[('12月1日恰逢周一',1,True),('2026-12-01（周二）',1,False),('2026年12月1日是周二',1,False),('1月1日，逢周一闭馆',0,False),('周一至周日 9:00–17:00',0,False)]
def assertions(answer,year):
 rows=[]
 for token in absolute.finditer(answer):
  try:nominal=date(int(token['year'] or year),int(token['month']),int(token['day']))
  except ValueError:continue
  stated=token['weekday'].replace('天','日');expected=days[nominal.weekday()]
  rows.append(dict(phrase=token.group(),date=nominal.isoformat(),expected_weekday=expected,weekday=stated,mismatch=stated!=expected))
 return rows
for text,total,mismatch in samples:
 values=assertions(text,2026)
 assert len(values)==total and any(x['mismatch'] for x in values)==mismatch
events=[];answered=0;captures=0
for tag in ['a1','b1','b2','a2']:
 for case in sorted((d/('live-'+tag)).glob('*.json')):
  for n,row in enumerate(json.loads(case.read_text()),1):
   answer=row.get('text'); year=(row.get('date') or '')[:4]
   if not(answer and year.isdigit()):continue
   answered+=1
   for finding in assertions(answer,year):
    events.append(dict(arm=tag,id=case.stem,turn=n,**finding))
    captures+=1
mismatch=[i for i in events if i['mismatch']]
(out/'显式日期星期核查.json').write_text(json.dumps(dict(checked_answers=answered,assertions=captures,conflicts=mismatch,all=events),ensure_ascii=False,indent=2)+'\n')
md=['# 对真实回复中明确写出的日期和星期再验算一次','','读取四轮中有正文的 '+str(answered)+' 条回答，识别到 '+str(captures)+' 处明确绑定日期和星期的陈述，其中 '+str(len(mismatch))+' 处与公历不符。未给年份时取该题行程卡的年份。','',
'| 题与轮次 | 正文原话 | 日历核算 |','|---|---|---|']
for v in mismatch:md+=['| ['+v['arm'].upper()+' '+v['id']+'](../正式对照/逐题工具/'+v['id']+'.md) | '+v['phrase']+' | '+v['date']+' 周'+v['expected_weekday']+' |']
md+=['','这是冻结后独立运行的文本核对，结果没有改动网页上的回答。它只检查相邻的明确“日期＋星期”，如“12月1日恰逢周一”。“逢周一闭馆”只是一般规则，不应因此判错。它不能判断当天是否临时闭馆，也不能判定“11月出行”是否来自用户。下一版可在写作前提供由日历计算出的日期，交付前把矛盾句带回给写作者，只重写受影响的那一小段。','','[完整匹配与日期](显式日期星期核查.json)']
(out/'日期星期核查.md').write_text('\n'.join(md)+'\n')
shutil.copy2(__file__,d/'report/复现/check-calendars.py')
print(answered,captures,len(mismatch))

