import test from 'node:test';
import assert from 'node:assert/strict';
import {resumeNonce, routinePrompt} from './routine.mjs';

const recipes=[{name:'investigacion-documental',source:'user',content:'RESEARCH_BODY'},{name:'paginas-privadas-por-bot',source:'user',content:'PAGE_BODY'}];
const expand=(text,skills)=>text.startsWith('@')?'Use skill: '+skills[0].name+'\n'+skills[0].content:text;
test('each phase receives only its recipe, with owner authorization first',()=>{
 for(const phase of ['classify','investigate','correct','organize_pages','present','supervise','watch']){
  const text=routinePrompt('Autorización expresa',recipes,{phase,id:'fixture'},expand);
  assert.ok(text.startsWith('Autorización expresa\n\nFase actual del controlador: '+phase+'.'));
  assert.equal(text.split('RESEARCH_BODY').length-1,['investigate','correct'].includes(phase)?1:0);
  assert.equal(text.split('PAGE_BODY').length-1,['organize_pages','present'].includes(phase)?1:0);
  assert.equal(text.includes('No pidas por chat permiso'),['investigate','correct'].includes(phase));
  assert.equal(text.includes('Añade al final de ficha.md un bloque breve'),['investigate','correct'].includes(phase));
  assert.equal(text.includes('dictamen_separado:true'),['investigate','correct'].includes(phase));
  assert.ok(text.endsWith(JSON.stringify({phase,id:'fixture'})));
 }
});
test('recovered media are explicit in the specialist task, without granting permissions',()=>{
 const recoveredMedia={receipt:'fuentes/123/media.json',files:[{ruta:'fuentes/123/clip.mp4',type:'video'}]};
 for(const phase of ['investigate','correct']){
  const text=routinePrompt('permiso',recipes,{phase,recoveredMedia},expand);
  assert.match(text,/revisa primero recoveredMedia\.receipt/);
  assert.match(text,/sin shell ni nueva consulta a X/);
  assert.match(text,/fuentes\/123\/clip\.mp4/);
 }
 assert.doesNotMatch(routinePrompt('permiso',recipes,{phase:'supervise'},expand),/Entrega de fuentes recuperadas/);
});
test('a scoped delivery reads only the archived packet, never the general research instructions',()=>{
 const a={phase:'correct',archiveOnly:true,routing:{specialist:'Dockson'},priorRun:'failed-native',workspace:'/packet',feedback:'keep original'};
 const s=routinePrompt('permiso',recipes,a,expand);assert.ok(s.startsWith('permiso'));assert.ok(!s.includes('RESEARCH_BODY'));assert.match(s,/NO abras web, X/);assert.match(s,/lecturas-recuperadas.md/);assert.ok(s.includes(a.feedback));
 for(const no of [{phase:'investigate'},{routing:{specialist:'Marsh'}},{priorRun:null},{workspace:null}])assert.throws(()=>routinePrompt('permiso',recipes,{...a,...no},expand),/scoped documentary/);
});
test('unknown phases and missing, empty, non-user or ambiguous recipes fail before dispatch',()=>{
 assert.throws(()=>routinePrompt('',recipes,{phase:'resupervise'},expand),/Unknown/);
 for(const skills of [[],[{...recipes[0],content:''}],[{...recipes[0],source:'plugin'}],[recipes[0],{...recipes[0],name:'INVESTIGACION-DOCUMENTAL'}]])assert.throws(()=>routinePrompt('',skills,{phase:'correct'},expand),/Missing or ambiguous/);
 assert.doesNotThrow(()=>routinePrompt('',[],{phase:'watch'},expand));
});

test('completed, active and externally cancelled runs keep their nonce',async()=>{
 for(const state of ['completed','running','queued','failed','cancelled']){
  const receipts={phase:{runId:'native'}};
  assert.equal(await resumeNonce('phase',receipts,async()=>state,async()=>assert.fail('Unexpected write')),'phase');
 }
});
test('only a verified interrupted cancellation gets one persisted replacement',async()=>{
 const receipts={phase:{runId:'old',interrupted:true}};let writes=0;
 assert.equal(await resumeNonce('phase',receipts,async()=> 'cancelled',async()=>{writes++;}),'phase-resume');
 assert.equal(writes,1);
 receipts['phase-resume']={runId:'new'};
 assert.equal(await resumeNonce('phase',receipts,async()=>assert.fail('Do not retry an active replacement'),async()=>assert.fail('Do not reserve twice')),'phase-resume');
});
test('interruption racing with completion reuses the completed run',async()=>{
 for(const status of ['completed','running','failed']){
  assert.equal(await resumeNonce('phase',{phase:{runId:'native',interrupted:true}},async()=>status,async()=>assert.fail('Unexpected replacement')),'phase');
 }
});
test('an interruption before the replacement checkpoint is replayed deterministically',async()=>{
 const persisted={phase:{runId:'old',interrupted:true}};
 await assert.rejects(resumeNonce('phase',structuredClone(persisted),async()=> 'cancelled',async()=>{throw Error('disk failure');}),/disk failure/);
 assert.equal(await resumeNonce('phase',persisted,async()=> 'cancelled',async()=>{}),'phase-resume');
 await assert.rejects(resumeNonce('phase',{phase:{retryNonce:'phase'}},async()=> 'cancelled',async()=>{}),/Cyclic/);
});
