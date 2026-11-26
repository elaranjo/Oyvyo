/* Coarse retained-resource detector for declared component soaks. It does not
 * prove absence of all leaks, native/GPU buffers or another workload/platform. */
const assert=require('node:assert/strict');
const median=v=>{assert(v.length&&v.every(x=>Number.isFinite(x)&&x>=0),'invalid_retention_samples');return [...v].sort((a,b)=>a-b)[Math.floor((v.length-1)/2)];};
function assess(cycles,config){
 assert(config?.durationMs===1200000&&config?.cycles===12&&config?.rssMarginFraction===.2&&config?.rssFloorMiB===128&&config?.heapFloorMiB===32&&config?.externalFloorMiB===32,'retention_policy_invalid');
 assert(Array.isArray(cycles)&&cycles.length===12,'retention_cycles_incomplete');
 assert(cycles.every((c,i)=>c.cycle===i+1&&c.releasedWorkers===true&&c.emptyQueues===true&&c.layaReady===true&&Array.isArray(c.postRelease)&&c.postRelease.length===3),'retention_release_unproved');
 const fields=['rssMiB','heapUsedMiB','externalMiB'];const windows={warm:cycles.slice(1,4),tail:cycles.slice(-3)};const metrics={};
 for(const field of fields){const warm=median(windows.warm.flatMap(c=>c.postRelease.map(s=>s[field]))),tail=median(windows.tail.flatMap(c=>c.postRelease.map(s=>s[field])));const floor=field==='rssMiB'?config.rssFloorMiB:field==='heapUsedMiB'?config.heapFloorMiB:config.externalFloorMiB;const margin=Math.max(floor,warm*config.rssMarginFraction);metrics[field]={warmMedian:warm,tailMedian:tail,growth:tail-warm,margin,exceeded:tail-warm>margin};}
 return {status:Object.values(metrics).some(m=>m.exceeded)?'growth-above-declared-tolerance':'no-growth-above-declared-tolerance',metrics,method:'Median of cycles2-4 vs10-12,3post-release samples each;RSS max(128MiB,20%),heap/external max(32MiB,20%);no forcedGC;not universal leak absence',releaseAcceptance:false};
}
module.exports={assess};
