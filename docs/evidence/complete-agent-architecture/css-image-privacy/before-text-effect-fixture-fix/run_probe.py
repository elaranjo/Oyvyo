from pathlib import Path
import os,sys,json,subprocess,time,tempfile,shutil
r=Path(__file__).resolve().parent;phase=sys.argv[1];assert phase in ['before','current'];receipts=[]
def alive(pid):
 try:os.kill(pid,0);return True
 except ProcessLookupError:return False
for kind,n in [(kind,n)for kind in (['private','duplicate']if phase=='before'else ['private','duplicate','public'])for n in range(1,2 if phase=='before'else 4)]:
 out=r/f'{phase}-{kind}-{n}';assert not out.exists();parent=Path(tempfile.mkdtemp(prefix='oyvyo-css-pixel-'));home=parent/'home';home.mkdir();tmp=parent/'tmp';tmp.mkdir();env={'PATH':'/usr/bin:/bin:/usr/sbin:/sbin','HOME':str(home),'TMPDIR':str(tmp),'LANG':'en_US.UTF-8','OYVYO_FRAME_FLOW_DIR':str(out),'OYVYO_FRAME_FLOW_MODE':'pair','OYVYO_CSS_PIXEL_KIND':kind,'OYVYO_CSS_PIXEL_PHASE':phase,'OYVYO_CSS_PIXEL_PROFILE':str(parent/'profile'),'OYVYO_CSS_PIXEL_CANDIDATE':str(r/'current-candidate.json')};known=set()
 with(r/f'{phase}-{kind}-{n}.log').open('w')as log:
  process=subprocess.Popen(['node_modules/electron/dist/Electron.app/Contents/MacOS/Electron','--force-color-profile=srgb','src/scripts/verify_css_image_privacy.cjs'],env=env,stdout=log,stderr=subprocess.STDOUT)
  (r/'running-process.json').write_text(json.dumps({'pid':process.pid,'phase':phase,'kind':kind,'round':n,'temporaryParent':str(parent)},indent=2)+'\n');print({'startedPid':process.pid,'phase':phase,'kind':kind,'round':n},flush=True)
  while process.poll()is None:
   rows=[tuple(map(int,b))for line in subprocess.check_output(['ps','-axo','pid=,ppid='],text=True).splitlines()if len(b:=line.split())==2];own={process.pid};size=-1
   while size!=len(own):size=len(own);own.update(pid for pid,ppid in rows if ppid in own)
   known.update(own);time.sleep(.1)
  code=process.wait()
 deadline=time.monotonic()+15
 while any(alive(pid)for pid in known)and time.monotonic()<deadline:time.sleep(.1)
 remaining=[pid for pid in known if alive(pid)];assert not remaining,remaining;d=json.loads((out/'results.json').read_text());assert Path(d['temporaryRoot'])==parent/'profile';shutil.rmtree(parent);receipt={'pid':process.pid,'phase':phase,'kind':kind,'round':n,'exitCode':code,'passed':d['passed'],'remainingObservedPids':remaining,'temporaryParent':str(parent),'temporaryParentRemovedAfterExit':not parent.exists()};receipts.append(receipt);(r/f'{phase}-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(receipt,flush=True);assert code==0 and d['passed'],d.get('error')
