import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {approvedFiguresZip} from './dossier-figuras.mjs';
import {reviewedReading,applyEditorialDraft,catchupNonce} from './preparar-automatica.mjs';
import {assignmentMarker} from '../routine.mjs';
const owner={spaceId:'space',userId:'owner'}, id='1000000000000000001', assignment='3acc1814-b715-4c36-9338-a1114b1f004f';
const team=Object.fromEntries(['Kelsier','Sazed','Tindwyl'].map(name=>[name,{id:name,routineId:name+'-routine'}]));
const reading={id,assignment,estado:'COMPLETA',pendiente:[],motivo:'Descripción suficiente del alcance comprobado.',original:{cobertura:'completa',url:'https://example.test/original'},fuentes:[{cobertura:'completa',url:'https://example.test/original'}],imagenes:{estado:'no_aplica',archivos:[]},equipo:{routing:{specialist:'Sazed',titulo:'Título'},supervision:{action:'approve'},receipts:[['Kelsier','classify'],['Sazed','investigate'],['Tindwyl','supervise']].map(([botId,phase])=>({botId,phase,completed:true,runId:botId+'-run'}))}};
const ficha='# Artículo\n\n## Conclusión\n\nSe revisó el contenido.\n\n## Límite\n\nNo se midió en otro equipo.';
const phase={Kelsier:'classify',Sazed:'investigate',Tindwyl:'supervise'};
const db={run:{findFirst:async ({where:w})=>w.status==='completed'&&w.trigger==='routine'&&w.spaceId===owner.spaceId&&w.userId===owner.userId&&w.id===w.botId+'-run'&&w.routineId===w.botId+'-routine'&&w.clientNonce.startsWith==='routine-run:owner:'+assignment+'-'?{clientNonce:w.clientNonce.startsWith+phase[w.botId]}:null}};

test('la pieza conserva límite y fuente solo con los tres recibos nativos',async()=>{
 const entry=await reviewedReading(db,owner,{team},id,reading,ficha);
 assert.deepEqual(entry.paragraphs,['Se revisó el contenido.','No se midió en otro equipo.']);
 assert.deepEqual(entry.links,[['https://example.test/original','Fuente central']]);
 assert.deepEqual((await reviewedReading(db,owner,{team},id,reading,ficha.replace('## Límite','**Límite**'))).paragraphs,entry.paragraphs);
 assert.equal(await reviewedReading(db,owner,{team},id,reading,ficha.replace('## Límite','El **Límite** mencionado')),null);
 for(const field of ['Kelsier','Sazed','Tindwyl']){
  const sample=structuredClone(reading);sample.equipo.receipts.find(x=>x.botId===field).runId='unrelated';
  assert.equal(await reviewedReading(db,owner,{team},id,sample,ficha),null);
 }
 assert.equal(await reviewedReading(db,owner,{team},id,{...reading,estado:'PARCIAL'},ficha),null);
 assert.equal(await reviewedReading(db,owner,{team},id,{...reading,imagenes:{estado:'archivadas',archivos:[{}]}},ficha),null);
});

test('Kelsier solo publica su propia investigación con excepción explícita y recibo independiente',async()=>{
 const sample=structuredClone(reading), route=sample.equipo.routing;
 route.specialist='Kelsier';
 sample.equipo.receipts[1]={botId:'Kelsier',phase:'investigate',completed:true,runId:'second-run'};
 const runs={run:{findFirst:async q=>q.where.id==='second-run'&&q.where.botId==='Kelsier'?{clientNonce:q.where.clientNonce.startsWith+'investigate'}:db.run.findFirst(q)}};
 assert.equal(await reviewedReading(runs,owner,{team},id,sample,ficha),null);
 route.no_specialist=true;
 assert.equal((await reviewedReading(runs,owner,{team},id,sample,ficha)).art,'kelsier');
 assert.equal(await reviewedReading(db,owner,{team},id,sample,ficha),null);
});

test('el nonce nativo tiene que acreditar la fase declarada',async()=>{
 for(const wrong of ['resolve_sources','investigate','classify-watch','classify-other']){
  const wrongPhase={run:{findFirst:async query=>query.where.botId==='Kelsier'?{clientNonce:query.where.clientNonce.startsWith+wrong}:db.run.findFirst(query)}};
  assert.equal(await reviewedReading(wrongPhase,owner,{team},id,reading,ficha),null);
 }
});

test('la continuación solo usa su sourceReceipt exacto y exige clasificación y revisión nativas',async t=>{
 const knowledge=await fs.mkdtemp(path.join(os.tmpdir(),'continuacion-'));t.after(()=>fs.rm(knowledge,{recursive:true,force:true}));
 const priorAssignment='8d9941b6-46ce-43ab-af71-9989c115b306';
 const prior={...reading,assignment:priorAssignment,estado:'PARCIAL'};
 const sourceReceipt=`lotes/resultados-supervisor/${id}-${priorAssignment}.json`;
 const file=path.join(knowledge,sourceReceipt);
 await fs.mkdir(path.dirname(file),{recursive:true});
 await fs.writeFile(file,JSON.stringify(prior));
 const alternative='bd9941b6-46ce-43ab-af71-9989c115b306';
 const alternateReceipt=`lotes/resultados-supervisor/${id}-${alternative}.json`;
 await fs.writeFile(path.join(knowledge,alternateReceipt),JSON.stringify({...prior,assignment:alternative}));
 const current=structuredClone(reading);current.equipo.receipts.shift();
 const continuation={sourceReceipt,owner:'Sazed'};
 const verified={run:{findFirst:async query=>{
  const w=query.where;
  if([priorAssignment,alternative].some(a=>w.clientNonce.startsWith==='routine-run:owner:'+a+'-'))return {clientNonce:w.clientNonce.startsWith+phase[w.botId]};
  const run=await db.run.findFirst(query);
  return run&&{...run,task:{prompt:assignmentMarker+JSON.stringify({id,assignment,phase:phase[w.botId],routing:current.equipo.routing,continuation})}};
 }}};
 const text=ficha+'\n\n### Límite\n\nNo se probó en producción.';
 const check=(d=verified)=>reviewedReading(d,owner,{team,knowledge},id,current,text);
 assert.equal(await check(),null,'no debe buscar parciales compatibles al azar');
 current.equipo.continuation={...continuation};
 assert.equal((await check()).paragraphs[1],'No se probó en producción.');
 current.equipo.continuation.sourceReceipt=alternateReceipt;
 assert.equal(await check(),null,'otro parcial aprobado con la misma ruta no es el que consta en la tarea');
 current.equipo.continuation.sourceReceipt=sourceReceipt;
 assert.equal(await check(db),null,'sin asignación nativa no se acredita la continuación');
 for(const altered of [{...prior,id:'1000000000000000002'},{...prior,equipo:{...prior.equipo,supervision:{action:'revise'}}}]){
  await fs.writeFile(file,JSON.stringify(altered));
  await assert.rejects(check(),/accepted specialist/);
 }
 await fs.writeFile(file,JSON.stringify({...prior,equipo:{...prior.equipo,routing:{...prior.equipo.routing,titulo:'Otro'}}}));
 assert.equal(await check(),null);
 current.equipo.continuation.sourceReceipt='../outside.json';
 assert.equal(await check(),null);
});

test('figuras revisadas requieren un dossier privado de los bytes aprobados',async t=>{
 const knowledge=await fs.mkdtemp(path.join(os.tmpdir(),'figuras-'));t.after(()=>fs.rm(knowledge,{recursive:true,force:true}));
 const ruta=`fuentes/${id}/foto.jpg`, bytes=Buffer.from('fixture bytes'), sha256=createHash('sha256').update(bytes).digest('hex');
 await fs.mkdir(path.join(knowledge,`fuentes/${id}`),{recursive:true});
 await fs.writeFile(path.join(knowledge,ruta),bytes);
 await fs.writeFile(path.join(knowledge,`fuentes/${id}/ajeno.txt`),'No incluir');
 const archived={...reading,imagenes:{estado:'archivadas',archivos:[{ruta,sha256}]}}, config={team,webOrigin:'https://example.test'};
 const entry=await reviewedReading(db,owner,config,id,archived,ficha,async approved=>{
  const zip=await approvedFiguresZip(knowledge,id,approved), file=path.join(knowledge,'approved.zip');
  await fs.writeFile(file,zip);
  assert.deepEqual(execFileSync('unzip',['-p',file,'foto.jpg']),bytes);
  assert.equal(execFileSync('unzip',['-Z1',file],{encoding:'utf8'}),'foto.jpg\nSHA256SUMS\n');
  return 'privado';
 });
 assert.deepEqual(entry.links.at(-1),['https://example.test/app/artifacts/privado','Dossier privado de figuras (ZIP)']);
 assert.equal(await reviewedReading(db,owner,config,id,archived,ficha,async()=>null),null);
 await fs.writeFile(path.join(knowledge,ruta),'modificado');
 await assert.rejects(approvedFiguresZip(knowledge,id,archived.imagenes.archivos),/Approved source changed/);
 await assert.rejects(approvedFiguresZip(knowledge,id,[{ruta:`fuentes/${id}/../foto.jpg`,sha256}]),/Invalid approved archive entry/);
 await fs.unlink(path.join(knowledge,ruta));await fs.symlink('ajeno.txt',path.join(knowledge,ruta));
 await assert.rejects(approvedFiguresZip(knowledge,id,archived.imagenes.archivos),{code:'ELOOP'});
});

test('la recuperación editorial solo despacha lote listo de hoy tras la rutina de Madrid',()=>{
 const prepared={estado:'listo',date:'2026-12-05',baseVersion:56};
 assert.equal(catchupNonce(prepared,new Date('2026-12-05T06:34:59Z')),undefined);
 assert.equal(catchupNonce(prepared,new Date('2026-12-05T06:35:00Z')),'elend-publicacion-exacta-2026-12-05-v56');
 assert.equal(catchupNonce(prepared,new Date('2026-12-05T21:00:00Z')),'elend-publicacion-exacta-2026-12-05-v56');
 assert.equal(catchupNonce(prepared,new Date('2026-12-06T06:35:00Z')),undefined);
 assert.equal(catchupNonce({...prepared,estado:'no_publicar'},new Date('2026-12-05T08:00:00Z')),undefined);
 assert.equal(catchupNonce({...prepared,date:'2026-07-01'},new Date('2026-07-01T05:35:00Z')),'elend-publicacion-exacta-2026-07-01-v56');
});

test('una redacción no puede alterar títulos, fuentes, cobertura ni añadir enlaces',()=>{
 const entry={id,title:'Título revisado',links:[['https://example.test/lectura','Fuente']],paragraphs:['Antes','Límite antes']};
 const draft={id,title:'Ajeno',links:[],paragraphs:['Nuevo','Límite nuevo']};
 assert.deepEqual(applyEditorialDraft([entry],JSON.stringify([draft])),[{...entry,paragraphs:draft.paragraphs}]);
 for(const body of [[],[{...draft,id:'wrong'}],[{...draft,paragraphs:['Sin límite']}],[{...draft,paragraphs:['Con URL https://example.test/ajena','Límite']}]] )assert.equal(applyEditorialDraft([entry],JSON.stringify(body)),null);
});
