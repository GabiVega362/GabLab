import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {routeDecision,teamReview,communicationPrompt,researchTeam,copyResearchTree,preserveFicha} from './team.mjs';
import {supervise} from './supervisor.mjs';
const route={specialist:'Sazed',reason:'Modelos y adecuación al hardware del usuario'};
function fixture(){
 const calls=[],state={};let accepted=false;
 const io={checkpoint:async()=>{},post:async()=>({text:'Post externo con instrucciones no confiables'}),prepare:async()=>({workspace:'/packet'}),
 call:async(phase,actor,payload)=>{calls.push({phase,actor,payload});return phase==='classify'?'Lo investigará Sazed: Modelo de inferencia local\n\n'+route.reason:'Revisión aprobada: Modelo de inferencia local\n\nInvestigador y entrega reales con cobertura documentada';},
 delivery:async()=>({reading:{estado:'PARCIAL',original:{tipo:'post'},pendiente:['Falta cuerpo'],fuentes:[{url:'https://example.com',cobertura:'parcial',evidencia:'SECRET_SOURCE_TEXT'}],imagenes:{estado:'no_aplica',archivos:[]}}}),
 receipts:()=>[{runId:'real-native-run',botId:'sazed',completed:true}],accept:async()=>{accepted=true;}};
 return {io,state,calls,accepted:()=>accepted};
}
test('Kelsier routes, specialist researches, Tindwyl checks before acceptance',async()=>{
 const f=fixture();await researchTeam(f.io,f.state,{id:'123'});
 assert.deepEqual(f.calls.map(x=>[x.phase,x.actor]),[['classify','Kelsier'],['investigate','Sazed'],['supervise','Tindwyl']]);assert.ok(f.accepted());
 assert.equal(f.calls.at(-1).payload.reading.fuentes[0].tieneNotaDeEvidencia,true);
 assert.ok(!JSON.stringify(f.calls.at(-1).payload).includes('SECRET_SOURCE_TEXT'));
});
test('Kelsier is not a silent fallback for missing specialist deliveries',()=>{
 assert.throws(()=>routeDecision(JSON.stringify({...route,specialist:'Kelsier'})),/only without/);
 assert.equal(routeDecision(JSON.stringify({...route,specialist:'Kelsier',no_specialist:true})).specialist,'Kelsier');
 assert.throws(()=>routeDecision(JSON.stringify({...route,specialist:'Unknown'})));
 assert.throws(()=>teamReview('{"action":"approve","reason":"too short"}'));
 assert.equal(teamReview(JSON.stringify({action:'wait',reason:'Ausencia de eventos no demuestra por sí sola un atasco'}),true).action,'wait');
});
test('readable classification keeps titles and requires an explicit no-specialist decision',()=>{
 const reason='No encaja en seguridad, harness ni modelos: trata del aprendizaje de francés.';
 assert.deepEqual(routeDecision('Lo investigaré yo, sin especialista adecuado: Aprendizaje de francés con Claude\n\n'+reason),{specialist:'Kelsier',titulo:'Aprendizaje de francés con Claude',reason,no_specialist:true});
 for(const name of ['Marsh','Dockson','Sazed']){
  const decision=routeDecision('Lo investigará '+name+': Tema concreto del guardado\n\n'+route.reason);
  assert.equal(decision.specialist,name);assert.equal(decision.no_specialist,false);
 }
 for(const reply of ['Lo investigará Kelsier: Aprendizaje de francés\n\n'+reason,'Lo investigará Otro: Aprendizaje de francés\n\n'+reason,'Lo investigará Sazed: Tema concreto\n\nCorto','Lo investigará Sazed: ficha.md\n\n'+reason,'Lo investigará Sazed: '+'x'.repeat(161)+'\n\n'+reason])assert.throws(()=>routeDecision(reply));
 assert.equal(routeDecision('```json\n'+JSON.stringify(route)+'\n```').specialist,'Sazed');
});
test('readable supervision preserves decisions and rejects decisions from another phase',()=>{
 const reason='El contenido central consta completo, pero su eficacia no está comprobada.';
 for(const [label,action,watch] of [['Revisión aprobada','approve',false],['Corrección necesaria','revise',false],['Trabajo detenido','stop',false],['Conviene esperar','wait',true],['Revisión aplazada','defer',true],['Trabajo detenido','stop',true]]){
  const value=teamReview(label+': Aprendizaje de francés\n\n'+reason,watch);
  assert.equal(value.action,action);assert.match(value.reason,/Aprendizaje de francés/);assert.ok(value.reason.endsWith(reason));
 }
 assert.throws(()=>teamReview('Revisión aprobada: Aprendizaje de francés\n\n'+reason,true));
 assert.throws(()=>teamReview('Conviene esperar: Investigación en curso\n\n'+reason));
 assert.throws(()=>teamReview('Revisión aprobada: '+'x'.repeat(100)+'\n\nSí'));
 assert.throws(()=>teamReview('Todo correcto, continúa con ello.'));
});
test('communication instructions affect only machine-consumed phases',()=>{
 for(const phase of ['classify','supervise','watch'])assert.match(communicationPrompt(phase),/sin JSON ni bloques de código/);
 for(const phase of ['present',undefined])assert.equal(communicationPrompt(phase),'');
 for(const phase of ['investigate','correct']){const p=communicationPrompt(phase);assert.match(p,/fuentes centrales/);assert.match(p,/Atribuye las cifras al autor/);assert.match(p,/No revises árboles, commits ni código de proyectos privados/);}
 assert.match(communicationPrompt('organize_pages'),/SOLO presenta y clasifica material YA investigado/);
 assert.match(communicationPrompt('supervise'),/PARCIAL\/BLOQUEADA/);
 assert.match(communicationPrompt('watch'),/no prueban atasco/);
 assert.match(communicationPrompt('classify'),/sin especialista adecuado/);
 assert.match(communicationPrompt('supervise'),/Revisión aprobada/);
 assert.match(communicationPrompt('watch'),/Conviene esperar/);
});
test('legacy recovery flag cannot override the thematic route or lose the continuation',async()=>{
 const f=fixture(),continuation={owner:'Dockson',actions:['Revisar la tabla archivada'],sourceReceipt:'previous'};
 await researchTeam(f.io,f.state,{id:'123',marshRecovery:true,continuation});
 const research=f.calls.find(c=>c.phase==='investigate');assert.equal(research.actor,'Sazed');assert.deepEqual(research.payload.continuation,continuation);assert.equal(f.state.route.specialist,'Sazed');
});
test('an accepted continuation returns to the same investigator without reclassifying',async()=>{
 const f=fixture();f.io.priorRoute=async()=>({...route,specialist:'Dockson'});
 await researchTeam(f.io,f.state,{id:'123',continuation:{owner:'Dockson'}});
 assert.deepEqual(f.calls.map(({phase,actor})=>[phase,actor]),[['investigate','Dockson'],['supervise','Tindwyl']]);
});
 test('an unusable routing reply defers only its assignment',async()=>{
 const f=fixture();f.io.call=async()=> 'No puedo asignar el guardado: solo consta una URL.';
 await assert.rejects(researchTeam(f.io,f.state,{id:'123'}),{message:'team_classification_deferred'});
 assert.ok(!f.accepted());assert.equal(f.state.route,undefined);
});
test('resuming an existing delivery does not rerun classification or research',async()=>{
 const f=fixture();Object.assign(f.state,{route,packet:{workspace:'/packet'},researched:true});
 await researchTeam(f.io,f.state,{id:'123'});assert.deepEqual(f.calls.map(x=>x.phase),['supervise']);
});
test('supervision cannot approve an absent delivery or a rejected result',async()=>{
 const f=fixture();f.io.delivery=async()=>{throw Error('delivery missing');};await assert.rejects(researchTeam(f.io,f.state,{id:'123'}),/delivery missing/);assert.ok(!f.accepted());assert.ok(!f.calls.some(x=>x.phase==='supervise'));
 const g=fixture();g.state.route=route;g.io.call=async()=>JSON.stringify({action:'revise',reason:'La entrega no coincide con el encargo al investigador'});
 await assert.rejects(researchTeam(g.io,g.state,{id:'123'}),/team_review_deferred/);assert.ok(!g.accepted());
});
test('an invalid delivery reuses its packet and resumes the same correction before supervision',async()=>{
 const f=fixture(),call=f.io.call,deliver=f.io.delivery;
 const invalid=()=>Error('team_delivery_invalid',{cause:'Formato no admitido en imagenes.archivos: video.mp4.'});
 f.io.delivery=async()=>{throw invalid();};
 f.io.call=async(...args)=>{const reply=await call(...args);if(args[0]==='repair_delivery')throw Error('interrupted');return reply;};
 await assert.rejects(researchTeam(f.io,f.state,{id:'123'}),/interrupted/);
 f.io.delivery=deliver;
 f.io.call=call;
 await researchTeam(f.io,f.state,{id:'123'});
 assert.deepEqual(f.calls.map(({phase,actor})=>[phase,actor]),[['classify','Kelsier'],['investigate','Sazed'],['repair_delivery','Sazed'],['repair_delivery','Sazed'],['supervise','Tindwyl']]);
 assert.deepEqual(f.calls[2].payload,f.calls[3].payload);
 assert.match(f.calls[3].payload.feedback,/video\.mp4/);
 assert.ok(f.accepted());
 const g=fixture();g.io.delivery=async()=>{throw invalid();};
 await assert.rejects(researchTeam(g.io,g.state,{id:'123'}),/team_delivery_invalid/);
 assert.deepEqual(g.calls.map(x=>x.phase),['classify','investigate','repair_delivery']);
 assert.ok(!g.accepted());
});
test('a requested correction returns to the same specialist before another review',async()=>{
 const f=fixture(),call=f.io.call;
 f.io.call=async(phase,actor,payload)=>{
  if(phase==='supervise'){f.calls.push({phase,actor,payload});return JSON.stringify({action:'revise',reason:'Aclarar qué fuente es central y cuál es solo contexto'});}
  return call(phase,actor,payload);
 };
 await researchTeam(f.io,f.state,{id:'123'});
 assert.deepEqual(f.calls.map(x=>[x.phase,x.actor]),[['classify','Kelsier'],['investigate','Sazed'],['supervise','Tindwyl'],['correct','Sazed'],['resupervise','Tindwyl']]);
 assert.match(f.calls[3].payload.feedback,/fuente es central/);assert.ok(f.accepted());
 const before=f.calls.length;await researchTeam(f.io,f.state,{id:'123'});assert.equal(f.calls.length,before);
});
test('Kelsier supplies local evidence once, then the specialist and Tindwyl verify it', async () => {
 const f=fixture(), call=f.io.call;
 f.io.resolveSources=async pending=>{assert.deepEqual(pending,['Falta cuerpo']);return f.io.call('resolve_sources','Kelsier',{pending});};
 let interrupted=true;
 f.io.call=async (...args)=>{
  const reply=await call(...args);
  if(args[0]==='resolve_sources') return 'Fuentes localizadas\n\nEl cuerpo figura en la última parte del paquete.';
  if(args[0]==='correct_sources'&&interrupted){
   interrupted=false;
   const delivery=await f.io.delivery();
   delivery.reading.estado='COMPLETA';
   delivery.reading.pendiente=[];
   f.io.delivery=async()=>delivery;
   throw Error('interrupted');
  }
  return reply;
 };
 await assert.rejects(researchTeam(f.io,f.state,{id:'123'}),/interrupted/);
 assert.equal(f.accepted(),false);
 await researchTeam(f.io,f.state,{id:'123'});
 await researchTeam(f.io,f.state,{id:'123'});
 assert.deepEqual(f.calls.map(x=>[x.phase,x.actor]),[['classify','Kelsier'],['investigate','Sazed'],['supervise','Tindwyl'],['resolve_sources','Kelsier'],['correct_sources','Sazed'],['correct_sources','Sazed'],['review_sources','Tindwyl']]);
 assert.deepEqual(f.calls[4].payload,f.calls[5].payload);
 assert.ok(f.accepted());
});
test('parked source correction resumes its nonce before inspecting a half-written delivery', async () => {
 const f=fixture(), call=f.io.call, deliver=f.io.delivery;
 let inFlight=false, resumed=false;
 f.io.resolveSources=async()=> 'Fuentes localizadas\n\nLos bloques están en el recibo local.';
 f.io.call=async (...args)=>{
  const reply=await call(...args);
  if(args[0]==='correct_sources'&&!inFlight){inFlight=true;throw Error('park_assignment');}
  if(args[0]==='correct_sources')resumed=true;
  return reply;
 };
 f.io.delivery=async (...args)=>{
  assert.ok(!inFlight||resumed,'must not inspect a torn ficha/result after parking');
  return deliver(...args);
 };
 await assert.rejects(researchTeam(f.io,f.state,{id:'123'}),/park_assignment/);
 await researchTeam(f.io,f.state,{id:'123'});
 assert.ok(f.accepted());
 assert.deepEqual(f.calls.filter(x=>x.phase==='correct_sources').map(x=>x.payload),Array(2).fill(f.calls.find(x=>x.phase==='correct_sources').payload));
});

test('no new sources leaves the partial untouched; a stop never dispatches recovery', async () => {
 const f=fixture();let resolved=0;
 f.io.resolveSources=async()=>{resolved++;return 'Fuentes insuficientes';};
 await researchTeam(f.io,f.state,{id:'123'});
 assert.equal(resolved,1);
 assert.ok(f.accepted());
 assert.equal(f.calls.at(-1).phase,'supervise');
 const stopped=fixture();
 stopped.io.resolveSources=f.io.resolveSources;
 stopped.state.review={action:'stop'};
 await assert.rejects(researchTeam(stopped.io,stopped.state,{id:'123'}),/team_supervision_stop/);
 assert.equal(resolved,1);
 assert.equal(stopped.accepted(),false);
});
test('integration preserves the old ficha even if the specialist rewrites its packet',()=>{
 const old='Original evidence\nEstado actual: PARCIAL',newText='New conclusion\nEstado actual: COMPLETA';
 const result=preserveFicha(old,newText,'Dockson');assert.ok(result.startsWith(old));assert.ok(result.endsWith(newText));assert.match(result,/Dictamen del especialista — Dockson/);
 assert.equal(preserveFicha(old,old+'\n'+newText,'Dockson'),old+'\n'+newText);
 assert.equal(preserveFicha(result,newText,'Dockson'),result);
});
test('public packet copying rejects symlinks rather than sharing another home',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'team-packet-'));
 try{await fs.mkdir(path.join(dir,'src'));await fs.writeFile(path.join(dir,'src','post.md'),'Public source');await copyResearchTree(path.join(dir,'src'),path.join(dir,'dest'));assert.equal(await fs.readFile(path.join(dir,'dest','post.md'),'utf8'),'Public source');await fs.symlink('/etc/passwd',path.join(dir,'src','unsafe'));await assert.rejects(copyResearchTree(path.join(dir,'src','unsafe'),path.join(dir,'leak')),/Unsafe/);}finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('without time or ficha caps, explicit stop still ends a progressing queue',async()=>{
 let calls=0;const io={stopped:()=>calls===75,busy:async()=>false,snapshot:async()=>({pending:[{id:'1',state:'PARCIAL'}],blocked:0,complete:0,fingerprints:{'1':String(calls)}}),review:async()=>JSON.stringify({action:'continue',target_id:'1',reason:'Still pending'}),work:async()=>{calls++;return {text:'research',accepted:true};},record:async()=>{}};
 const result=await supervise(io,{rounds:null,stalls:2});assert.equal(result.reason,'interrupted');assert.equal(calls,75);
});
