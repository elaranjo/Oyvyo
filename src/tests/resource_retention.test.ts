import { describe,it,expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
const requireLocal=createRequire(path.join(process.cwd(),'package.json'));
const {assess}=requireLocal('./src/scripts/resource_retention.cjs');
const config={durationMs:1200000,cycles:12,rssMarginFraction:.2,rssFloorMiB:128,heapFloorMiB:32,externalFloorMiB:32};
const data=()=>Array.from({length:12},(_,i)=>({cycle:i+1,releasedWorkers:true,emptyQueues:true,layaReady:true,postRelease:Array.from({length:3},()=>({rssMiB:1000,heapUsedMiB:20,externalMiB:10}))}));
describe('coarse post-release retention detector, declared synthetic samples',()=>{
 it('retains scope and does not call a stable sample universally leak-free',()=>{expect(assess(data(),config)).toMatchObject({status:'no-growth-above-declared-tolerance',releaseAcceptance:false});});
 it.each(['rssMiB','heapUsedMiB','externalMiB'])('flags sustained %s growth',field=>{const d=data();d.forEach((c,i)=>c.postRelease.forEach(s=>{(s as any)[field]+=i*100;}));expect(assess(d,config).status).toBe('growth-above-declared-tolerance');});
 it('uses medians without hiding sustained high tail samples',()=>{const d=data();d[11].postRelease[2].rssMiB=9000;expect(assess(d,config).status).toBe('no-growth-above-declared-tolerance');d.slice(-3).forEach(c=>c.postRelease.forEach(s=>{s.rssMiB=9000;}));expect(assess(d,config).status).toBe('growth-above-declared-tolerance');});
 it.each(['releasedWorkers','emptyQueues','layaReady'])('rejects missing %s proof',field=>{const d=data();(d[5]as any)[field]=false;expect(()=>assess(d,config)).toThrow('retention_release_unproved');});
 it('rejects incomplete cycles or a policy weakened after observation',()=>{expect(()=>assess(data().slice(1),config)).toThrow('retention_cycles_incomplete');expect(()=>assess(data(),{...config,rssMarginFraction:9})).toThrow('retention_policy_invalid');});
 it('rejects nonfinite data rather than inferring zero growth',()=>{const d=data();d[9].postRelease[0].heapUsedMiB=NaN;expect(()=>assess(d,config)).toThrow('invalid_retention_samples');});
});
