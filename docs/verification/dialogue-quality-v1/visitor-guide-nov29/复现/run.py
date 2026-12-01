import freeze_series as f,shutil
d=f.here;parent=d.parent;health=f.probe();assert health.get('positive');exp=f.freeze(health)
m=f.load(exp/'manifest.json');previous=f.load(parent/'delivery/frozen/manifest.json');assert m['A']==previous['A'] and m['evaluation']==previous['evaluation']
for file in (parent/'frozen/A/receipts').glob('*.json'):shutil.copy2(file,exp/'A/receipts'/file.name)
shutil.copy2(parent/'frozen/A/upstream.jsonl',exp/'A/upstream.jsonl')
f.store(d/'transfer.json',{'identical_A_1':m['A']['sha256'],'prior_submissions':27,'previous_candidate':previous['B']['sha256'],'blind_seal':f.load(d/'sealed-new/seal.json')['sha256']})
procs=[]
try:
 procs.append(f.preview(exp,'B',4431));procs.append(f.preview(exp,'A',4430))
 for arm,port in [('B1',4431),('B2',4431),('A2',4430)]:f.run_all(exp,arm,port,'core')
 f.event('core_collected_review_required')
finally:
 for p in procs:p.terminate()
 for p in procs:
  try:p.wait(6)
  except:p.kill()

