// Installed Rakazo API context; synthetic receipts, no models, all native Page rows rolled back.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createDb} from '/app/packages/db/src/database/client.ts';
import {runAsSystem,runAsTenant} from '/app/packages/db/src/database/row-security.ts';
import {pageTools} from '/app/packages/adapters/src/runs/tools/run-tools-pages.ts';
import {botId,routineId,approvedPacket,prepareDaily,madridDay,reviewedReading,applyEditorialDraft,catchupNonce} from './preparar-automatica.mjs';
import {pageId} from './tirada-nativa.mjs';
import {readPreparedEdits} from './save-prepared.mjs';
import {assignmentMarker} from '../routine.mjs';
const root=path.dirname(approvedPacket);
assert.ok(root.startsWith('/tmp/elend-cycle-')&&pageId.startsWith('fixture-'),'Refuse to run against the live packet or Page');
const sha=s=>createHash('sha256').update(s).digest('hex');
const {prisma:db,pool}=createDb(process.env.DATABASE_URL,{poolMax:1,applicationName:'elend-segunda-tirada-rollback'});
const cf=JSON.parse(await fs.readFile('/data/documentary-supervisor/config.json','utf8'));
const [prev,id]=['1000000000000000001','1000000000000000002'];
const reference='https://example.test/archivo';
const date=madridDay();
const yesterday=new Date(new Date(date+'T12:00Z').getTime()-86400000).toISOString().slice(0,10);
const earlier={fecha:yesterday,desde:0,hasta:1,hash:sha(JSON.stringify([prev])),archivo:reference};
const base=`const edicion = {
  fecha: ${JSON.stringify(yesterday)},
  etiqueta: ${JSON.stringify('Edición · '+yesterday)},
  cobertura: ${JSON.stringify(earlier)},
  historico: [],
  piezas: [
    ${JSON.stringify({seccion:'Todos los guardados nuevos',enlaces:[{titulo:'Anterior',url:'https://x.com/i/status/'+prev},{titulo:'Archivo',url:reference}]})},
  ],
};
const tinta = 'black';
function Edicion({children,visible}) { return visible ? <div>{children}</div> : null; }
export default function Fixture() {
  const estado={}, coleccion={current:{}}, vista='Hoy', guardar=()=>{coleccion.current={...coleccion.current,id};};
  const id='old', anteriores={}, f={}, hoy=true, saved={ed:anteriores[id]??(hoy?edicion.fecha:'')};
  return <Page title="Tirada ficticia">
    {<Edicion estado={estado} menu={[["anterior","vin","Modelos"]]} coleccion={coleccion} visible={vista==='Hoy'} guardarFicha={guardar}>
      <h3>Lectura anterior conservada</h3>
    </Edicion>}
  </Page>;
}
`;
const current=randomUUID(),prior=randomUUID(),alternate=randomUUID(),item={estado:'COMPLETA',ficha:`fichas/${id}.md`};
const sourceReceipt=`lotes/resultados-supervisor/${id}-${prior}.json`, alternateReceipt=`lotes/resultados-supervisor/${id}-${alternate}.json`;
const team=cf.team, route={specialist:'Sazed',titulo:'La segunda lectura'};
const receipt=(name,phase)=>({botId:team[name].id,phase,completed:true,runId:`fixture-${name}-${phase}`});
const accepted={id,assignment:current,estado:'COMPLETA',pendiente:[],motivo:'Una segunda lectura de prueba.',original:{cobertura:'completa',url:'https://example.test/documento'},fuentes:[{cobertura:'completa',url:'https://example.test/documento'}],imagenes:{estado:'no_aplica',archivos:[]},equipo:{routing:route,supervision:{action:'approve'},receipts:[receipt('Sazed','correct'),receipt('Tindwyl','supervise')],continuation:{owner:'Sazed',sourceReceipt}}};
const previous={...accepted,assignment:prior,estado:'PARCIAL',equipo:{routing:route,supervision:{action:'approve'},receipts:[receipt('Kelsier','classify'),{...receipt('Tindwyl','supervise'),runId:'fixture-revision-previa'}]}};
const text='# Segunda lectura\n\n## Conclusión\n\nContenido nuevo revisado.\n\n### Límite\n\nSin medición propia.';
const config={team,knowledge:root,configPath:path.join(root,'config.json')};
const rollback=Error('ROLLBACK_SECOND_EDITION');
try {
 const owner=await runAsSystem('Resolve fixture owner without modifying bot',()=>db.bot.findFirstOrThrow({where:{id:botId,spaceId:cf.spaceId},select:{spaceId:true,userId:true}}));
 const nonce=(a,stage)=>`routine-run:${owner.userId}:${a}-${stage}`;
 const runs=[
  [accepted.equipo.receipts[0],current,'Sazed','correct_sources-'+sha('sources')],
  [accepted.equipo.receipts[1],current,'Tindwyl','review_sources-'+sha('sources')],
  [previous.equipo.receipts[0],prior,'Kelsier','classify'],
  [previous.equipo.receipts[1],prior,'Tindwyl','supervise'],
  [previous.equipo.receipts[0],alternate,'Kelsier','classify'],
  [previous.equipo.receipts[1],alternate,'Tindwyl','supervise'],
 ].map(([r,a,who,stage])=>({id:r.runId,...owner,botId:team[who].id,routineId:team[who].routineId,trigger:'routine',status:'completed',clientNonce:nonce(a,stage),task:a===current?{prompt:assignmentMarker+JSON.stringify({id,assignment:a,phase:r.phase,routing:route,continuation:accepted.equipo.continuation})}:null}));
 const messages=new Map();
 const run={findFirst:async({where})=>runs.find(r=>Object.entries(where).every(([k,v])=>typeof v==='object'&&v?.startsWith?r[k].startsWith(v.startsWith):r[k]===v))};
 const json=(p,v)=>fs.writeFile(path.join(root,p),JSON.stringify(v));
 await fs.mkdir(path.join(root,'lotes/resultados-supervisor'),{recursive:true});
 await fs.mkdir(path.join(root,'fichas'));
 await json('fichas-borradas.json',{format:1,done:[],pending:null});
 await json('indice.json',{items:{[prev]:{estado:'COMPLETA'},[id]:item}});
 await json(sourceReceipt,previous);
 await json(alternateReceipt,{...previous,assignment:alternate});
 for(const p of [sourceReceipt,alternateReceipt])await fs.utimes(path.join(root,p),1,1);
 await json(`lotes/resultados-supervisor/${id}-${current}.json`,accepted);
 await fs.writeFile(path.join(root,item.ficha),text);
 const entry=await reviewedReading({run},owner,config,id,accepted,text);
 assert.equal(entry.paragraphs[1],'Sin medición propia.');
 const draft=JSON.stringify([{id,paragraphs:['Redacción nueva aprobada.',entry.paragraphs[1]]}]);
 const key=sha(JSON.stringify([entry])).slice(0,32);
 const fingerprint=sha(JSON.stringify(applyEditorialDraft([entry],draft)));
 for(const [who,a,name,value] of [['draft',botId,routineId,draft],['review',team.Tindwyl.id,team.Tindwyl.routineId,'APROBADA SHA INCORRECTA']]){
  runs.push({id:who,...owner,botId:a,routineId:name,trigger:'routine',status:'completed',clientNonce:`routine-run:${owner.userId}:elend-${who==='draft'?'redaccion-'+key:'revision-'+fingerprint.slice(0,32)}`});
  messages.set(who,value);
 }
 await runAsTenant(owner,async()=>{
  await assert.rejects(db.$transaction(async tx=>{
   const confined=new Proxy(tx,{get(t,k){return k==='$transaction'?fn=>fn(confined):Reflect.get(t,k)}});
   await tx.page.create({data:{...owner,id:pageId,botId,title:'Fixture editorial',visibility:'private',currentVersion:57,versions:{create:{version:57,title:'Fixture editorial',source:base,code:''}}}});
   const prepareDb={page:tx.page,run,message:{findMany:async({where})=>[{blocks:[{kind:'text',text:messages.get(where.runId)}]}]}};
   const finalReceipt=`lotes/resultados-supervisor/${id}-${current}.json`;
   await json(finalReceipt,{...accepted,equipo:{...accepted.equipo,continuation:{owner:'Sazed',sourceReceipt:alternateReceipt}}});
   const swapped=await prepareDaily(prepareDb,owner,config,{day:date});
   assert.equal(swapped.estado,'no_publicar');assert.match(swapped.motivo,/recibos/);
   await json(finalReceipt,accepted);
   const bad=await prepareDaily(prepareDb,owner,config,{day:date});
   assert.equal(bad.estado,'no_publicar');assert.match(bad.motivo,/aprobación/);
   messages.set('review','APROBADA '+fingerprint);
   const ready=await prepareDaily(prepareDb,owner,config,{day:date});
   assert.equal(ready.estado,'listo');assert.equal(ready.baseVersion,57);
   const nonce=catchupNonce(ready,new Date(date+'T18:00Z'));
   const actorRun={...owner,botId,routineId,trigger:'routine',clientNonce:`routine-run:${owner.userId}:${nonce}`};
   const ctx={deps:{prisma:confined},run:actorRun,bot:{id:botId},thread:{groupId:null},secrets:[],trust:{loadAutoReviewPreference:async()=>({skipApprovals:false})}};
   const page=await tx.page.findUniqueOrThrow({where:{id:pageId}});
   const edits=await readPreparedEdits(ctx,page,base);
   const native=await pageTools.save_page(ctx,{args:{pageId,edits,approvedVersion:57},finish:r=>r});
   assert.equal(native.version,58,native.error);assert.equal(native.pageId,pageId);
   const versions=await tx.pageVersion.findMany({where:{pageId},orderBy:{version:'asc'},select:{version:true,source:true}});
   const packet=JSON.parse(await fs.readFile(approvedPacket,'utf8'));
   assert.deepEqual(versions.map(v=>v.version),[57,58]);assert.equal(versions[0].source,base);
   assert.equal(sha(versions[1].source.trimEnd()),packet.expectedSha);
   assert.match(versions[1].source,/Redacción nueva aprobada/);
   assert.match(versions[1].source,/Lectura anterior conservada/);
   assert.match(versions[1].source,/"desde":1,"hasta":2/);
   assert.equal((await tx.page.findUniqueOrThrow({where:{id:pageId}})).visibility,'private');
   await assert.rejects(readPreparedEdits(ctx,{...page,currentVersion:58},versions[1].source),/Fuera de la rutina/);
   throw rollback;
  },{timeout:20000}),e=>e===rollback);
  assert.equal(await db.page.count({where:{...owner,id:pageId}}),0);
  assert.equal(await db.pageVersion.count({where:{pageId}}),0);
 });
 console.log('PASS segunda tirada no vacía: continuación nativa, parcial alternativo rechazado, aprobación incorrecta rechazada, aprobación exacta, save_page nativo 57→58, cobertura 1→2, fuente SHA exacta, privacidad e histórico, replay rechazado; rollback: 0 Pages/versiones, 0 modelos');
} finally {await db.$disconnect();await pool.end()}
