import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {reserveAssignment,sealDelivery,recordReview,acceptedDelivery} from './expediente.mjs';
import {researchTeam} from './team.mjs';
import {publicationIntent,reconcilePublication} from './expediente-publicacion.mjs';

const id='1234567890123456789', team={Dockson:{id:'specialist'},Tindwyl:{id:'reviewer'}};
const temp=async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'expediente-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir};
const approve={action:'approve',reason:'Entrega sintética coherente con sus referencias.'};
const revise={action:'revise',reason:'La corrección de prueba aún no está justificada.'};

test('piloto: dos peticiones, E1 aprobada, publicación con respuesta perdida, E2 devuelta',async t=>{
  const root=await temp(t),indexFile=path.join(root,'indice.json');
  const item={versionExpediente:1,estado:'PENDIENTE',ultimaEntrega:null,ultimaAceptada:null,ultimaPublicada:null};
  const save=()=>fs.writeFile(indexFile,JSON.stringify({items:{[id]:item}}));await save();
  const [chat,routine]=await Promise.all([reserveAssignment(root,id,'alta'),reserveAssignment(root,id,'alta')]);assert.equal(chat,routine);
  const assignment={id,assignment:chat},route={specialist:'Dockson',reason:'Especialista del piloto documental.'};
  let n=1,list=[],ref,observed,decision=approve;
  const delivery=()=>{const reading={...assignment,estado:'COMPLETA',pendiente:[],original:{tipo:'post'},fuentes:[],imagenes:{estado:'no_aplica',archivos:[]}};return {reading,ficha:'Estudio E'+n,raw:JSON.stringify(reading)}};
  const io={checkpoint:async()=>{},post:async()=>({}),priorRoute:async()=>route,prepare:async()=>({workspace:'fixture'}),
    call:async(phase,actor,payload)=>{if(phase==='correct')throw Error('Pausa tras devolución');const review=phase==='supervise';list.push({runId:(review?'t':'e')+n,botId:team[actor].id,phase,completed:true});if(review){observed=payload.revision;return JSON.stringify(decision)}},
    delivery:async()=>delivery(), receipts:()=>list,
    seal:async(_,d)=>{ref=await sealDelivery(root,id,{asignacion:chat,runEntrega:'e'+n},d.ficha,d.raw);item.ultimaEntrega=ref;await save();return ref},
    recordDecision:async(r,d)=>{assert.deepEqual(r,observed);await recordReview(root,id,r,d,'t'+n,{routing:route,receipts:[...list]})},
    accept:async()=>{const approved=await acceptedDelivery(root,id,{...item,ultimaAceptada:ref},team);item.ultimaAceptada=ref;item.estado=approved.reading.estado;await save()}};
  await researchTeam(io,{},assignment);assert.equal(item.ultimaAceptada.runEntrega,'e1');
  const page={id:'fixture-page',visibility:'private',version:10,source:'antes'},intent=publicationIntent(page,'E1',ref,'fixture-artifact','fixture-editor');
  assert.equal(reconcilePublication(intent,page,null,false).status,'send');const saved={...page,source:'E1',version:11};
  assert.equal(reconcilePublication(intent,page,null,true).status,'pending');assert.equal(reconcilePublication(intent,saved,null,true).status,'pending');
  const effect={id:'fixture-effect',status:'completed',kind:'save_page',runId:'fixture-editor',result:{pageId:page.id,version:11}};
  const confirmation=reconcilePublication(intent,saved,effect,true);assert.equal(confirmation.status,'confirmed');item.ultimaPublicada=confirmation.published;await save();
  n=2;list=[];decision=revise;await assert.rejects(researchTeam(io,{},assignment),/Pausa tras devolución/);
  const restored=JSON.parse(await fs.readFile(indexFile)).items[id];assert.deepEqual([restored.ultimaEntrega,restored.ultimaAceptada,restored.ultimaPublicada].map(x=>x.runEntrega),['e2','e1','e1']);
  assert.equal((await acceptedDelivery(root,id,restored,team)).ficha,'Estudio E1');await assert.rejects(acceptedDelivery(root,id,{...restored,ultimaAceptada:restored.ultimaEntrega},team),/Aprobación/);
  assert.equal(reconcilePublication(intent,{...saved,version:12},effect,true).status,'conflict');assert.throws(()=>reconcilePublication(intent,saved,{...effect,result:{pageId:'otra',version:11}},true),/distinto/);
});

test('sello idempotente, conflicto de bytes, referencias inválidas, recibos y corrupción',async t=>{
  const root=await temp(t),a=await reserveAssignment(root,id,'alta'),ref={asignacion:a,runEntrega:'delivery'},raw=JSON.stringify({id,assignment:a});
  const [s,s2]=await Promise.all([1,2].map(()=>sealDelivery(root,id,ref,'Texto sintético',raw)));assert.deepEqual(s,s2);
  await assert.rejects(sealDelivery(root,id,ref,'Distinto',raw),/Conflicto/);await assert.rejects(sealDelivery(root,id,{...ref,runEntrega:'../s'},'x',raw),/Referencia/);
  const ctx={routing:{specialist:'Dockson'},receipts:[{botId:'specialist',runId:'delivery',phase:'correct',completed:true},{botId:'reviewer',runId:'review',phase:'supervise',completed:true}]};
  await recordReview(root,id,s,approve,'review',ctx);await recordReview(root,id,s,approve,'review',ctx);await assert.rejects(recordReview(root,id,s,revise,'review',ctx),/Conflicto/);
  const item={versionExpediente:1,ultimaAceptada:s};await assert.rejects(acceptedDelivery(root,id,item,{...team,Tindwyl:{id:'otro'}}),/Aprobación/);
  assert.equal(await acceptedDelivery(root,id,{...item,ultimaAceptada:null},team),null);
  const target=path.join(root,'lotes/resultados-supervisor/revisiones',id,a,'delivery','resultado.json');await fs.appendFile(target,' ');await assert.rejects(acceptedDelivery(root,id,item,team),/Huellas/);
  await assert.rejects(reserveAssignment(root,id,'../x'),/Generación/);
});
