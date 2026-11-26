from pathlib import Path
import json,hashlib,statistics,math
root=Path(__file__).resolve().parent
read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
config=read(root/'frozen-evaluation.json');truth={r['id']:r['groundTruth']['verdict'] for r in config['cases']}
runs=[read(root/f'round-{i}/results.json') for i in range(1,4)]
assert len(truth)==12 and set(truth.values())=={'valid','invalid','uncertain'}
seen=set();allcases=[]
for i,r in enumerate(runs,1):
 assert r['round']==i and r['executionCompleted'] and r['normalShutdown'] and r['sidecarStopped'] and r['temporaryDataRemoved']
 assert r['frozenInputsUnchanged'] and r['modelDownloads']==0 and r['outboundProxyRequests']==0 and len(r['cases'])==24
 for p,h in r['frozenSha256'].items():assert sha(p)==h,p
 for c in r['cases']:
  key=(i,c['variant'],c['caseId']);assert key not in seen;seen.add(key)
  p=json.loads(c['raw']);consistent=set(p)=={'verdict','reason'} and p['reason'] in config['criteria']['reasonConsistency'].get(p['verdict'],[])
  correct=consistent and p['verdict']==truth[c['caseId']]
  assert c['consistent']==consistent and c['correct']==correct and c['expected']==truth[c['caseId']]
  assert c['falseValid']==(p['verdict']=='valid' and c['expected']!='valid')
  allcases.append({**c,'round':i})
assert len(seen)==72 and all((i,v,c) in seen for i in range(1,4) for v in config['variants'] for c in truth)
summary={}
for variant in config['variants']:
 rows=[c for c in allcases if c['variant']==variant];latencies=sorted(c['latencyMs'] for c in rows)
 confusion={expected:{predicted:sum(c['expected']==expected and c['predicted']==predicted for c in rows) for predicted in ['valid','invalid','uncertain']} for expected in ['valid','invalid','uncertain']}
 summary[variant]={'calls':len(rows),'correct':sum(c['correct'] for c in rows),'falseValid':sum(c['falseValid'] for c in rows),'validControlsLabeledValid':confusion['valid']['valid'],'validControlsConsistentValid':sum(c['expected']=='valid' and c['predicted']=='valid' and c['consistent'] for c in rows),'consistentFalseValid':sum(c['falseValid'] and c['consistent'] for c in rows),'validControls':12,'inconsistentResponses':sum(not c['consistent'] for c in rows),'confusion':confusion,'latencyMs':{'p50':statistics.median(latencies),'p95NearestRank':latencies[math.ceil(.95*len(latencies))-1],'min':min(latencies),'max':max(latencies)},'qualityGatePassed':all(c['correct'] for c in rows)}
result={'executionCompleted':True,'qualityGatePassed':all(c['correct'] for c in allcases),'acceptance':'not-attested','uniqueSyntheticCases':12,'independentProcesses':3,'promptVariants':2,'realInferenceCalls':72,'correct':sum(c['correct'] for c in allcases),'falseValid':sum(c['falseValid'] for c in allcases),'consistentFalseValid':sum(c['falseValid'] and c['consistent'] for c in allcases),'variants':summary,'roundPredictionsAgreeByCase':all(len({c['predicted'] for c in allcases if c['caseId']==id and c['variant']==variant})==1 for id in truth for variant in config['variants']),'candidateSha256':runs[0]['candidateSha256'],'model':runs[0]['model'],'runtimeRelease':runs[0]['runtimeRelease'],'productionReviewIntegrated':False,'limitations':['Text-only component corpus; no real browser/page holdout, user task delivery or product semantic gate.','Greedy predictions repeated in independent processes are not72 unique or statistically independent cases.','Latency covers SDK/Rust/actual model call, not browser/UI E2E; load time excludes preceding status verification. No CPU/RSS or actual GPU-layer observation.','New corpus and criteria frozen before first candidate run; model training contamination unknown. After execution this corpus is exposed and cannot be relabeled fresh holdout.']}
assert all(r['candidateSha256']==result['candidateSha256'] and r['model']==result['model'] and r['runtimeRelease']==result['runtimeRelease'] for r in runs)
(root/'aggregate.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');print(json.dumps(result,ensure_ascii=False,indent=2))
