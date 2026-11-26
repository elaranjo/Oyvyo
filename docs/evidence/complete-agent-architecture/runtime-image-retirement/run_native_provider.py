from pathlib import Path
import os,json,subprocess,time,tempfile,shutil,hashlib,base64
r=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def alive(pid):
 try:os.kill(pid,0);return True
 except ProcessLookupError:return False
receipts=[]
for mode,n in [(mode,n)for mode in ['pair','after-only','grounding','cancel','invalidate']for n in range(1,4)]:
 out=r/'native-provider'/f'{mode}-{n}';assert not out.exists()
 parent=Path(tempfile.mkdtemp(prefix='oyvyo-runtime-image-parent-'));heaps=parent/'heaps';heaps.mkdir();home=parent/'home';home.mkdir();tmp=parent/'tmp';tmp.mkdir()
 env={'PATH':'/usr/bin:/bin:/usr/sbin:/sbin','HOME':str(home),'TMPDIR':str(tmp),'LANG':'en_US.UTF-8',
  'OYVYO_FRAME_FLOW_DIR':str(out),'OYVYO_FRAME_FLOW_MODE':mode,'OYVYO_SIDECAR_PATH':str(Path('target/release/oyvyo-agent').resolve()),
  'OYVYO_IMAGE_RETIREMENT_CANDIDATE':str(r/'current-candidate.json'),'OYVYO_IMAGE_RETIREMENT_PROTOCOL':str(r/'native-configuration.json'),'OYVYO_IMAGE_RETIREMENT_BACKEND':'native-provider','OYVYO_IMAGE_RETIREMENT_HEAP_DIR':str(heaps)}
 known=set()
 with(r/f'native-{mode}-{n}.log').open('w')as log:
  process=subprocess.Popen([str(Path('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron').resolve()),'--force-color-profile=srgb','src/scripts/verify_runtime_image_retirement.cjs'],env=env,stdout=log,stderr=subprocess.STDOUT)
  (r/'running-native-process.json').write_text(json.dumps({'pid':process.pid,'mode':mode,'round':n,'temporaryParent':str(parent)},indent=2)+'\n');print({'startedPid':process.pid,'mode':mode,'round':n},flush=True)
  while process.poll()is None:
   rows=[tuple(map(int,b))for line in subprocess.check_output(['ps','-axo','pid=,ppid='],text=True).splitlines()if len(b:=line.split())==2]
   own={process.pid};size=-1
   while size!=len(own):size=len(own);own.update(pid for pid,ppid in rows if ppid in own)
   known.update(own);time.sleep(.2)
  code=process.wait()
 deadline=time.monotonic()+15
 while any(alive(pid)for pid in known)and time.monotonic()<deadline:time.sleep(.1)
 remaining=[pid for pid in known if alive(pid)];result=json.loads((out/'results.json').read_text());assert not remaining,remaining
 (out/'exit-confirmed.json').write_text(json.dumps({'pid':process.pid,'observedPids':sorted(known),'remainingObservedPids':remaining,'exitCode':code},indent=2)+'\n')
 try:
  pngs=list(sorted(heaps.glob('capture-*.png')));prefixes={};images=[]
  for file in pngs:
   data=file.read_bytes();encoded=base64.b64encode(data).decode();assert len(encoded)>1024;prefix=encoded[:1024];key=hashlib.sha256(prefix.encode()).hexdigest();prefixes[key]=prefix;images.append({'name':file.name,'imageSha256':sha(file),'prefixSha256':key,'prefixCharacters':1024})
  snapshots=[]
  for snapshot in result['heapSnapshots']:
   file=Path(snapshot['path']);assert file.parent==heaps and sha(file)==snapshot['sha256'];data=json.loads(file.read_text());counts={key:sum(prefix in text for text in data['strings'])for key,prefix in prefixes.items()};snapshots.append({**snapshot,'matchingStringsByPrefixSha256':counts});del data
  positive=next(s for s in snapshots if s['name']=='caller-owned-positive');first=next(i for i in images if i['name']==f"capture-{result['firstSuccessfulCapture']}.png");detector=positive['matchingStringsByPrefixSha256'][first['prefixSha256']]>0
  retired=[s for s in snapshots if s['name']in ['after-task','after-teardown']];absent=len(retired)==2 and all(count==0 for s in retired for count in s['matchingStringsByPrefixSha256'].values())
  persistent_matches=[]
  for file in [p for p in parent.rglob('*')if p.is_file()and not p.is_symlink()and heaps not in p.parents]+[p for p in out.rglob('*')if p.is_file()]:
   data=file.read_bytes()
   if any(prefix.encode()in data for prefix in prefixes.values())or any(png.read_bytes()in data for png in pngs):persistent_matches.append(str(file))
  native_control=next(s for s in snapshots if s['name']=='native-buffer-owned-positive')['nativeWrappers'];assert native_control['liveImages']>0 and native_control['liveBuffers']>0
  assert all(s['nativeWrappers']['trackedImages']>0 and s['nativeWrappers']['trackedBuffers']>0 and s['nativeWrappers']['liveImages']==0 and s['nativeWrappers']['liveBuffers']==0 for s in retired)
  derived={'captureBackend':'native-provider','nativeOwnedControl':native_control,'schemaVersion':1,'mode':mode,'childFunctionalPassed':result['passed'],'frozenInputsUnchanged':result.get('frozenInputsUnchanged',False),'images':images,'snapshots':snapshots,'positiveControlDetected':detector,'allRetiredPrefixesAbsent':absent,'rawHeapsRetained':False,'persistentMatchingFiles':persistent_matches,'passed':code==0 and result['passed']and detector and absent and not persistent_matches}
 except Exception as error:
  derived={'schemaVersion':1,'passed':False,'analysisError':str(error),'rawHeapsRetained':False,'snapshotMetadata':result.get('heapSnapshots',[])}
 shutil.rmtree(parent);derived['temporaryParentRemovedAfterNativeExit']=not parent.exists();(out/'retirement.json').write_text(json.dumps(derived,indent=2)+'\n')
 receipt={'pid':process.pid,'mode':mode,'round':n,'exitCode':code,'functionalPassed':result['passed'],'retirementPassed':derived['passed'],'remainingObservedPids':remaining,'temporaryParentRemovedAfterNativeExit':derived['temporaryParentRemovedAfterNativeExit']};receipts.append(receipt);(r/'native-provider-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipt,flush=True);assert derived['passed'],derived
