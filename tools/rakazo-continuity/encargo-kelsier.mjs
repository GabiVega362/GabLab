// The scheduler consumes the *native effect*, never a file or instructions found in a bot's home.
import path from 'node:path';
import {reserveAssignment} from './expediente.mjs';
import {reviewedCheckpoint} from './retomar.mjs';
const validId=id=>typeof id==='string'&&/^\d{10,25}$/.test(id);
const nonceId=(nonce,id)=>/^cuaderno:\d{4}-\d{2}-\d{2}:\d{10,25}$/.test(nonce??'')&&nonce.endsWith(':'+id);
const ticket=id=>'knowledge/guardados-x/encargo-'+id+'.json';
export function formalText(id){return 'Encarga el estudio '+id}
function sourceMatches(m,owner,id){
  if(m?.role!=='user'||m.authorUserId!==owner.userId||!Array.isArray(m.blocks)||m.blocks.length!==1||m.blocks[0]?.kind!=='text')return false;
  const text=m.blocks[0].text;
  return text===formalText(id)||(nonceId(m.clientNonce,id)&&text==='Kelsier, continúa el estudio de este guardado: https://x.com/i/status/'+id+'. Retoma la ficha existente sin duplicar el trabajo y dime cómo queda.');
}
export function formalOrder(effect,owner,config){
  const p=config.pilotoEncargo,id=p?.id,r=effect?.run,t=r?.thread;
  if(!validId(id)||config.spaceId!==owner.spaceId||!config.allowedIds.includes(id)||!p?.desde||!Number.isFinite(Date.parse(p.desde)))return null;
  if(!r?.sourceMessageId||r.sourceMessage?.id!==r.sourceMessageId||r.sourceMessage.threadId!==r.threadId||t?.id!==r.threadId||!t||t.botId!==config.team.Kelsier.id||t.groupId!==null||t.userId!==owner.userId||t.spaceId!==owner.spaceId||r.userId!==owner.userId||r.spaceId!==owner.spaceId||r.botId!==t.botId||r.trigger!=='user'||r.status!=='completed'||!(new Date(r.createdAt).getTime()>=Date.parse(p.desde))||!sourceMatches(r.sourceMessage,owner,id))return null;
  const rel=ticket(id),req=effect.request,res=effect.result;
  if(effect.spaceId!==owner.spaceId||effect.runId!==r.id||effect.kind!=='write_file'||effect.status!=='completed'||res?.ok!==true||res.path!==rel||req?.path!==rel||typeof req.content!=='string'||req.content.length>150)return null;
  let body;try{body=JSON.parse(req.content)}catch{return null}
  if(!body||Object.keys(body).length!==2||body.id!==id||body.accion!=='retomar')return null;
  return {id,effectId:effect.id,runId:r.id,messageId:r.sourceMessageId};
}

// Query only Kelsier's successful tool calls for private, owner-authored requests after enrolment.
export async function findFormalOrders(db,owner,config){
  const p=config.pilotoEncargo;if(!validId(p?.id)||!config.allowedIds.includes(p.id)||config.spaceId!==owner.spaceId)return [];
  const since=new Date(p.desde);if(!Number.isFinite(+since))throw Error('Inicio de piloto no válido');
  const actor=config.team.Kelsier.id,orders=new Map();let cursor;
  do{
    const rows=await db.externalEffect.findMany({where:{spaceId:owner.spaceId,kind:'write_file',status:'completed',createdAt:{gte:since},run:{...owner,botId:actor,trigger:'user',status:'completed',createdAt:{gte:since},thread:{...owner,botId:actor,groupId:null},sourceMessage:{role:'user',authorUserId:owner.userId}}},orderBy:{id:'asc'},take:32,...(cursor?{cursor:{id:cursor},skip:1}:{}),select:{id:true,runId:true,kind:true,status:true,spaceId:true,request:true,result:true,run:{select:{id:true,userId:true,spaceId:true,botId:true,threadId:true,trigger:true,status:true,createdAt:true,sourceMessageId:true,thread:{select:{id:true,userId:true,botId:true,spaceId:true,groupId:true}},sourceMessage:{select:{id:true,threadId:true,role:true,authorUserId:true,clientNonce:true,blocks:true}}}}}});
    for(const e of rows){const o=formalOrder(e,owner,config);if(o&&!orders.has(o.messageId))orders.set(o.messageId,o)}
    cursor=rows.length===32?rows.at(-1).id:null;
  }while(cursor);
  return [...orders.values()];
}

// Under the controller's existing exclusive lock. Commit reservation and source receipt in the
// same ledger replacement; a marker on disk or a bot reply alone can never dispatch a study.
export async function admitFormalOrder(db,owner,config,root,ledger,items,order,checkpoint,{reviewed=reviewedCheckpoint}={}){
  const {id,messageId}=order,item=items[id];
  if(!validId(id)||!owner?.userId||!owner.spaceId||id!==config.pilotoEncargo?.id||!config.allowedIds.includes(id)||config.spaceId!==owner.spaceId||!item||typeof messageId!=='string'||!/^c[a-z0-9]{8,64}$/.test(messageId))throw Error('Encargo fuera del piloto');
  if(Object.hasOwn(ledger.encargosKelsier??{},messageId))return ledger.encargosKelsier[messageId];
  // This enrolment is a single real pilot, not permission for a loop of retries.
  const prior=Object.values(ledger.encargosKelsier??{}).find(x=>x.id===id&&x.assignment);if(prior)return prior;
  const previous=ledger.active?.id===id?ledger.active:ledger.parked?.[id];let work,status;
  if(ledger.incidents?.[id]||!['PENDIENTE','PARCIAL'].includes(item.estado))status=item.estado==='COMPLETA'?'ya_completa':'no_admitido';
  else if(previous){work=previous;status='en_curso'}
  else if(ledger.deferred?.includes(id)){
    if(config.resumeReviewed!==true)status='no_admitido';
    else{work=await reviewed(db,owner,config,root,id,messageId);if(work?.id!==id||work.ownerRequest!==messageId||!work.team?.route?.specialist)throw Error('Revisión ajena al pedido');status='retomar'}
  }else if(item.estado==='PARCIAL'&&!ledger.continuations?.[id])status='no_admitido';
  else{const assignment=await reserveAssignment(root,id,item.ultimaEntrega?.runEntrega??ledger.continuations?.[id]?.sourceReceipt?.match(/-([a-f0-9-]{36})\.json$/)?.[1]??'alta');work={id,assignment,reservedAt:Date.now(),continuation:ledger.continuations?.[id]??null,result:path.posix.join('lotes/resultados-supervisor',id+'-'+assignment+'.json')};status='reservado'}
  const saved={...order,status,...(work?{assignment:work.assignment}:{})};
  const next=structuredClone(ledger);(next.encargosKelsier??={})[messageId]=saved;
  if(work&&!previous){(next.expedientes??={})[id]??={versionExpediente:1,ultimaEntrega:null,ultimaAceptada:null,ultimaPublicada:null};(next.parked??={})[id]=work;if(status==='reservado')next.used++;else{next.deferred=next.deferred.filter(x=>x!==id);delete next.stalls?.[id];delete next.deferredInputs?.[id]}}
  await checkpoint(next);Object.assign(ledger,next);return saved;
}
