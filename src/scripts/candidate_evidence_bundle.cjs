/* Assemble only already attested reports. Never creates gate outcomes, signs,
 * rebuilds, installs or publishes; the resulting bundle still needs attestation. */
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const gate=require('./agent_candidate_gate.cjs');
const provenance=require('./candidate_provenance.cjs');
const result=(status,issueCodes=[],candidateId)=>({schemaVersion:1,status,issueCodes:[...new Set(issueCodes)],...(candidateId?{candidateId}:{}),publicationAuthorized:false,bundleAttestationRequired:true});
function references(bundle,reports){
 const refs=new Map();const add=ref=>{if(ref.path==='bundle.json')throw new Error('bundle_path_reserved');const prior=refs.get(ref.path);if(prior&&prior.sha256!==ref.sha256)throw new Error('evidence_path_conflict');refs.set(ref.path,ref);};
 for(const [name,required]of Object.entries(gate.CHECKS)){
  add(bundle.gates[name]);const report=reports[name];
  for(const check of [...required,...(name==='signing'&&report.target==='darwin-arm64'?['notarization']:[])])for(const ref of report.checks[check].evidence)add(ref);
  if(name==='quality')for(const row of report.scenarios)for(const run of row.runs)for(const ref of run.evidence)add(ref);
 }
 return [...refs.values()].sort((a,b)=>a.path.localeCompare(b.path));
}
async function assembleEvidence(options){
 let candidateId;
 try{
  const manifest=gate.readJson(options.manifestFile);candidateId=gate.encodedHash(manifest);
  if(fs.existsSync(options.outputDirectory))return result('blocked',['assembly_output_exists'],candidateId);
  const beforeManifest=gate.digestFile(options.manifestFile),matrix=options.matrixReader(),reports={},gates={};
  for(const name of Object.keys(gate.CHECKS)){
   const ref={path:name+'.json',sha256:gate.digestFile(path.join(options.reportDirectory,name+'.json'))};
   reports[name]=gate.readJson(gate.evidenceFile(options.reportDirectory,ref));gates[name]=ref;
  }
  const bundle={schemaVersion:1,candidateId,matrixSha256:gate.encodedHash(matrix),gates};
  const validate=(root)=>gate.verify(options.artifactsDirectory,gate.readJson(options.manifestFile),bundle,root,options.identityReader(),options.matrixReader());
  const initial=validate(options.reportDirectory);if(initial.status!=='eligible')return result('blocked',initial.issueCodes,candidateId);
  const subjects=[['manifest',options.manifestFile],...Object.keys(gates).map(name=>[name,gate.evidenceFile(options.reportDirectory,gates[name])])];
  const proof=await (options.attest??provenance.verifySubjects)(subjects,manifest.revision);
  if(proof?.verified!==true)return result('blocked',['producer_provenance_unverified'],candidateId);
  const current=validate(options.reportDirectory);
  if(current.status!=='eligible'||gate.digestFile(options.manifestFile)!==beforeManifest||current.candidateId!==candidateId)return result('blocked',[...current.issueCodes,'attested_subject_changed'],candidateId);
  const refs=references(bundle,reports);
  // Exclusive creation: an existing result is reviewable and never replaced.
  fs.mkdirSync(options.outputDirectory);
  for(const ref of refs){const source=gate.evidenceFile(options.reportDirectory,ref),destination=path.join(options.outputDirectory,...ref.path.split('/'));fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(source,destination,fs.constants.COPYFILE_EXCL);}
  const copied=validate(options.outputDirectory),afterCopy=validate(options.reportDirectory);
  if(copied.status!=='eligible'||afterCopy.status!=='eligible'||gate.digestFile(options.manifestFile)!==beforeManifest||copied.candidateId!==candidateId)throw new Error('assembly_subject_changed');
  fs.writeFileSync(path.join(options.outputDirectory,'bundle.json'),JSON.stringify(bundle,null,2)+'\n',{flag:'wx'});
  return {...result('assembled',[],candidateId),verifiedSubjects:subjects.length,copiedFiles:refs.length};
 }catch(error){const codes=new Set(['bundle_path_reserved','evidence_path_conflict','assembly_subject_changed']);return result('blocked',[codes.has(error?.message)?error.message:'assembly_inputs_unavailable_or_invalid'],candidateId);}
}
async function main(){
 const [artifactsDirectory,manifestFile,reportDirectory,outputDirectory,diagnosticFile,...extra]=process.argv.slice(2);
 if(!diagnosticFile||extra.length){console.error('usage_candidate_artifacts_manifest_reports_output_diagnostic');process.exitCode=1;return;}
 const repo=path.resolve(__dirname,'../..');const diagnostic=await assembleEvidence({artifactsDirectory,manifestFile,reportDirectory,outputDirectory,
  identityReader:()=>({target:`${process.platform}-${process.arch}`,revision:execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),sourceFingerprint:gate.sourceFingerprint(repo)}),
  matrixReader:()=>gate.readJson(path.join(repo,'openspec/changes/complete-agent-architecture/acceptance-matrix.json'))});
 try{fs.writeFileSync(diagnosticFile,JSON.stringify(diagnostic,null,2)+'\n');}catch{console.error('assembly_diagnostic_unavailable');process.exitCode=1;return;}
 console.log(JSON.stringify(diagnostic));if(diagnostic.status!=='assembled')process.exitCode=1;
}
module.exports={assembleEvidence};
if(require.main===module)void main();
