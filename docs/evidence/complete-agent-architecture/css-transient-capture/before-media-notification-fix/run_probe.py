from pathlib import Path
import os,sys,tempfile,subprocess,json,time,shutil
r=Path(__file__).resolve().parent;mode='probe';receipts=[]
def alive(pid):
 try:os.kill(pid,0);return True
 except ProcessLookupError:return False
for backend,kind,n in [(backend,kind,n)for backend in ['native-provider','cdp']for kind in ['transient','timer','stable']for n in range(1,4)]:
 out=r/backend/f'{kind}-{n}';assert not out.exists();parent=Path(tempfile.mkdtemp(prefix='oyvyo-css-transient-'));home=parent/'home';home.mkdir();tmp=parent/'tmp';tmp.mkdir();env={'PATH':'/usr/bin:/bin:/usr/sbin:/sbin','HOME':str(home),'TMPDIR':str(tmp),'LANG':'en_US.UTF-8','OYVYO_CSS_TRANSIENT_PROFILE':str(parent/'profile'),'OYVYO_CSS_TRANSIENT_OUT':str(out),'OYVYO_CSS_TRANSIENT_KIND':kind,'OYVYO_CSS_TRANSIENT_BACKEND':backend};known=set()
 with(r/f'{backend}-{kind}-{n}.log').open('w')as log:
  process=subprocess.Popen(['node_modules/electron/dist/Electron.app/Contents/MacOS/Electron','--force-color-profile=srgb',str(r/'probe.cjs')],env=env,stdout=log,stderr=subprocess.STDOUT)
  (r/'running-process.json').write_text(json.dumps({'pid':process.pid,'mode':mode,'backend':backend,'kind':kind,'round':n,'temporaryParent':str(parent)},indent=2)+'\n')
  while process.poll()is None:
   rows=[tuple(map(int,b))for line in subprocess.check_output(['ps','-axo','pid=,ppid='],text=True).splitlines()if len(b:=line.split())==2];own={process.pid};size=-1
   while size!=len(own):size=len(own);own.update(pid for pid,ppid in rows if ppid in own)
   known.update(own);time.sleep(.1)
  code=process.wait()
 deadline=time.monotonic()+15
 while any(alive(pid)for pid in known)and time.monotonic()<deadline:time.sleep(.1)
 remaining=[pid for pid in known if alive(pid)];assert not remaining,remaining
 shutil.rmtree(parent);d=json.loads((out/'results.json').read_text());receipt={'pid':process.pid,'mode':mode,'backend':backend,'kind':kind,'round':n,'exitCode':code,'passed':d['passed'],'remainingObservedPids':remaining,'temporaryRootRemovedAfterExit':not parent.exists()};receipts.append(receipt);(r/f'{mode}-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipt,flush=True);assert code==0 and d['passed'],d.get('error')
