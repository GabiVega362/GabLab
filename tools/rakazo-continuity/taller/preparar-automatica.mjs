import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {bookmarkRows,studyBrief} from '../revista.mjs';
import {acceptedDelivery,operationalItem,revisionRoot} from '../expediente.mjs';
import {absentFromNotebook} from '../ficha-borrada.mjs';
import {assignmentMarker,dispatchRoutine} from '../routine.mjs';
import {artifact} from '../pages.mjs';
import {approvedFiguresZip} from './dossier-figuras.mjs';
import {isDeepStrictEqual} from 'node:util';
import {readContinuationReceipt} from '../team.mjs';
import {nativeEdition,pageId,serializePacket} from './tirada-nativa.mjs';

export const botId='REPLACE_EDITORIAL_BOT_ID', routineId='REPLACE_EDITORIAL_ROUTINE_ID';
export const approvedPacket='/data/documentary-supervisor/tirada-aprobada-elend.json';
const sha=s=>createHash('sha256').update(s.trimEnd()).digest('hex');
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
export const madridDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
export function catchupNonce(prepared,now=new Date()){
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(now);
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  if(prepared.estado==='listo'&&prepared.date===date&&Number.isSafeInteger(prepared.baseVersion)&&prepared.baseVersion>0&&time>='07:35')return `elend-publicacion-exacta-${date}-v${prepared.baseVersion}`;
}
export const editorialPrompt=`Publicación programada de Elend, 07:30 Europe/Madrid. Llama una sola vez a save_page con {"pageId":"${pageId}","preparedEdition":true}. La herramienta carga y verifica la tirada privada aprobada de hoy. No uses otras herramientas, no transcribas el parche y no reintentes ni escribas de otra forma. Si la herramienta no devuelve un recibo de escritura con una versión nueva, indica que se conserva la última edición y el motivo.`;

const nativePhases={classify:['classify'],investigate:['investigate'],correct:['correct','repair_delivery','correct_sources','entrega-archivada'],supervise:['supervise','resupervise','review_sources']};
function matchesContinuation(prompt,reading,phase){
  if(typeof prompt!=='string')return false;
  const at=prompt.lastIndexOf(assignmentMarker);
  if(at<0)return false;
  let assignment;
  try{assignment=JSON.parse(prompt.slice(at+assignmentMarker.length));}catch{return false;}
  const {continuation,routing}=reading.equipo;
  return assignment?.id===reading.id&&assignment.assignment===reading.assignment&&assignment.phase===phase&&
    isDeepStrictEqual(assignment.routing,routing)&&assignment.continuation?.owner===continuation.owner&&
    assignment.continuation?.sourceReceipt===continuation.sourceReceipt;
}

async function hasReceipt(db,owner,reading,actor,phases,matchContinuation=false){
  const prefix=`routine-run:${owner.userId}:${reading.assignment}-`;
  for(const receipt of reading.equipo.receipts??[]){
    if(receipt.completed!==true||receipt.botId!==actor.id||!phases.includes(receipt.phase)||!receipt.runId)continue;
    const run=await db.run.findFirst({where:{...owner,id:receipt.runId,botId:actor.id,routineId:actor.routineId,trigger:'routine',status:'completed',clientNonce:{startsWith:prefix}},select:{clientNonce:true,...(matchContinuation&&{task:{select:{prompt:true}}})}});
    if(!run?.clientNonce?.startsWith(prefix))continue;
    const nonce=run.clientNonce.slice(prefix.length);
    const suffix=/^(?:-pedido-[a-zA-Z0-9_]+)?(?:-(?:[a-f0-9]{64}|[a-f0-9-]{36}))?(?:-(?:resume|concurrency-retry|authorized-provider-retry))*$/;
    if(nativePhases[receipt.phase].some(phase=>nonce.startsWith(phase)&&suffix.test(nonce.slice(phase.length)))&&
      (!matchContinuation||matchesContinuation(run.task?.prompt,reading,receipt.phase)))return true;
  }
  return false;
}

async function classified(db,owner,config,reading){
  const seen=new Set();
  const {id,equipo:{routing}}=reading;
  while(!seen.has(reading.assignment)){
    seen.add(reading.assignment);
    if(await hasReceipt(db,owner,reading,config.team.Kelsier,['classify']))return true;
    const continuation=reading.equipo.continuation;
    if(!continuation)return false;
    if(!await hasReceipt(db,owner,reading,config.team[routing.specialist],['investigate','correct'],true)||
       !await hasReceipt(db,owner,reading,config.team.Tindwyl,['supervise'],true))return false;
    const prior=await readContinuationReceipt(config.knowledge,id,continuation);
    if(!isDeepStrictEqual(prior.equipo.routing,routing)||!await hasReceipt(db,owner,prior,config.team.Tindwyl,['supervise']))return false;
    reading=prior;
  }
  return false;
}

export async function reviewedReading(db,owner,config,id,reading,text,dossier){
  const name=reading?.equipo?.routing?.specialist, actor=config.team[name];
  if(reading?.id!==id||!/^[a-f0-9-]{36}$/.test(reading.assignment)||reading.estado!=='COMPLETA'||reading.pendiente?.length!==0||reading.original?.cobertura!=='completa'||reading.equipo?.supervision?.action!=='approve'||!(['Dockson','Sazed','Marsh'].includes(name)||(name==='Kelsier'&&reading.equipo.routing.no_specialist===true))||!actor)return null;
  const images=reading.imagenes, archived=images?.estado==='archivadas';
  if(!Array.isArray(images?.archivos)||(archived?(!images.archivos.length||!dossier):(images.estado!=='no_aplica'||images.archivos.length!==0)))return null;
  if(!await hasReceipt(db,owner,reading,actor,['investigate','correct'])||!await hasReceipt(db,owner,reading,config.team.Tindwyl,['supervise']))return null;
  if(!await classified(db,owner,config,reading))return null;
  const title=reading.equipo.routing.titulo?.trim(), section=text.slice(text.lastIndexOf('\n# ')+1), brief=studyBrief(section,reading.motivo);
  const urls=[...new Set([reading.original.url,...reading.fuentes.filter(f=>f.cobertura==='completa').map(f=>f.url)])];
  if(!title||!brief||!urls.length||urls.some(url=>!/^https:\/\/\S+$/.test(url)))return null;
  const limit=[...section.matchAll(/^(?:#{2,3}[ \t]+Límite|\*\*Límite\*\*)[ \t]*\n(?:[ \t]*\n)*([^#\s][^\n]*)/gm)].at(-1)?.[1].trim();
  if(!limit)return null;
  const links=urls.slice(0,4).map(url=>[url,url===reading.original.url?'Fuente central':'Fuente de la lectura']);
  if(archived){
    if(!config.webOrigin?.startsWith('https://')||new URL(config.webOrigin).origin!==config.webOrigin)return null;
    const artifactId=await dossier(images.archivos);
    if(!/^[-\w]+$/.test(artifactId??''))return null;
    links.push([config.webOrigin+'/app/artifacts/'+artifactId,'Dossier privado de figuras (ZIP)']);
  }
  return {id,title,art:{Marsh:'marsh',Dockson:'kelsier',Kelsier:'kelsier',Sazed:'vin'}[name],topic:{Marsh:'Seguridad',Dockson:'Agentes',Kelsier:'Investigación general',Sazed:'Modelos e inferencia'}[name],paragraphs:[brief,limit],links};
}

async function editorialDelivery(db,owner,actor,nonce,assignment,dispatch){
  const where={...owner,botId:actor.id,routineId:actor.routineId,trigger:'routine',clientNonce:`routine-run:${owner.userId}:${nonce}`};
  const read=()=>db.run.findFirst({where,select:{id:true,status:true}});
  let run=await read();
  if(!run&&dispatch)await dispatchRoutine(db,owner,actor.routineId,actor.id,nonce,assignment);
  const deadline=Date.now()+180_000;
  while(dispatch&&Date.now()<deadline&&(!run||['queued','running'].includes(run.status))){await delay(4000);run=await read();}
  if(run?.status!=='completed')return null;
  const messages=await db.message.findMany({where:{runId:run.id,role:'bot'},orderBy:{seq:'asc'},select:{blocks:true}});
  return {id:run.id,text:messages.flatMap(m=>m.blocks.filter(b=>b.kind==='text').map(b=>b.text)).join('\n').trim()};
}

export function applyEditorialDraft(entries,text){
  let draft;try{draft=JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{return null;}
  if(!Array.isArray(draft)||draft.length!==entries.length||draft.some((d,i)=>d?.id!==entries[i].id||!Array.isArray(d.paragraphs)||d.paragraphs.length!==2||d.paragraphs.some(p=>typeof p!=='string'||!p.trim()||p.length>800||p.includes('://'))))return null;
  return entries.map((entry,i)=>({...entry,paragraphs:draft[i].paragraphs}));
}

export async function prepareDaily(db,owner,config,{day=madridDay(),persist=true}={}){
  const target=approvedPacket;
  async function save(packet){
    if(persist){
      const tmp=target+'.'+randomUUID();
      try{await fs.writeFile(tmp,serializePacket(packet),{flag:'wx',mode:0o600});await fs.rename(tmp,target);}finally{await fs.rm(tmp,{force:true});}
    }
    return {estado:packet.estado,motivo:packet.motivo,date:day,baseVersion:packet.baseVersion};
  }
  const wait=motivo=>save({estado:'no_publicar',motivo,date:day});
  try {
    const page=await db.page.findFirstOrThrow({where:{...owner,id:pageId,botId,visibility:'private',groupId:null},select:{currentVersion:true,versions:{orderBy:{version:'desc'},take:1,select:{source:true,version:true}}}});
    const live=page.versions[0];if(live?.version!==page.currentVersion)throw Error('Versión privada incoherente');
    const pending=await json(target).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
    const intent=pending?.estado==='listo'?pending:pending?.conflict;
    if(intent && page.currentVersion!==intent.baseVersion){
      const effects=page.currentVersion===intent.baseVersion+1&&sha(live.source)===intent.expectedSha
        ? await db.externalEffect.findMany({where:{spaceId:owner.spaceId,kind:'save_page',status:'completed',run:{...owner,botId,routineId,trigger:'routine',thread:{groupId:null}},AND:[{result:{path:['pageId'],equals:pageId}},{result:{path:['version'],equals:page.currentVersion}}]},select:{id:true,result:true}}) : [];
      const receipt=effects.find(({result})=>!result.error&&!result.unchanged&&!result.alreadyPublished);
      if(!receipt)return save({estado:'no_publicar',date:day,motivo:'La Page cambió sin el recibo del paquete preparado. Requiere revisión.',conflict:{baseVersion:intent.baseVersion,expectedSha:intent.expectedSha}});
      console.log('Elend: recibo nativo verificado',receipt.id,'v'+page.currentVersion);
    }
    const checkpoint=JSON.parse(/^  cobertura: (\{[^\n]+\}),$/m.exec(live.source)?.[1]??'null');
    if(!Number.isSafeInteger(checkpoint?.hasta)||checkpoint.hasta<0)throw Error('Sin checkpoint de la portada');
    const index=path.join(config.knowledge,'indice.json'), raw=await fs.readFile(index,'utf8'), items=JSON.parse(raw).items, rows=bookmarkRows(items);
    const cohort=rows.slice(checkpoint.hasta);
    // Always check the existing checkpoint, even on an empty day.
    if(!cohort.length||day===checkpoint.fecha){nativeEdition(live,rows,day,[]);return wait('No hay una tirada nueva pendiente.');}
    const gone=await absentFromNotebook(path.dirname(config.configPath));
    const entries=[];
    const folder=path.join(config.knowledge,'lotes/resultados-supervisor');
    const names=await fs.readdir(folder);
    for(const {id} of cohort){
      if(gone.has(id))return wait('Hay un guardado retirado en el lote; no se republicará.');
      const item=await operationalItem(config,id,items[id]);
      if(item.estado!=='COMPLETA'||item.ficha!==`fichas/${id}.md`)return wait('El lote aún tiene lecturas pendientes de revisión.');
      let reading,text;
      const files=await Promise.all(names.filter(n=>new RegExp(`^${id}-[a-f0-9-]{36}\\.json$`).test(n)).map(async n=>{const file=path.join(folder,n);return {file,time:(await fs.stat(file)).mtimeMs};}));
      files.sort((a,b)=>b.time-a.time);
      if(item.versionExpediente!==undefined){const accepted=await acceptedDelivery(revisionRoot(config,id),id,item,config.team);reading=accepted?.reading;text=accepted?.ficha;}
      else{
        if(files.length){reading=await json(files[0].file);text=await fs.readFile(path.join(config.knowledge,item.ficha),'utf8');}
      }
      if(!text)return wait('Falta una ficha con recibo.');
      const entry=await reviewedReading(db,owner,config,id,reading,text,persist?async approved=>{
        const bytes=await approvedFiguresZip(config.knowledge,id,approved);
        const saved=await artifact(db,owner,botId,`guardado-${id}-figuras.zip`,'application/zip',bytes);
        return saved.id;
      }:undefined);
      if(!entry)return wait('Faltan recibos, cobertura completa o figuras listas para publicar.');
      entries.push(entry);
    }
    const key=sha(JSON.stringify(entries)).slice(0,32);
    const draft=await editorialDelivery(db,owner,{id:botId,routineId},'elend-redaccion-'+key,{phase:'draft_native_edition',entries},persist);
    const drafted=draft&&applyEditorialDraft(entries,draft.text);
    if(!drafted)return wait('Falta el borrador editorial de Elend o no cubre todo el lote.');
    const fingerprint=sha(JSON.stringify(drafted));
    const review=await editorialDelivery(db,owner,config.team.Tindwyl,'elend-revision-'+fingerprint.slice(0,32),{phase:'review_native_edition',entries,drafted,fingerprint},persist);
    if(review?.text!==`APROBADA ${fingerprint}`)return wait('Falta la aprobación de Tindwyl para este borrador exacto.');
    const candidate=nativeEdition(live,rows,day,drafted);
    if(!candidate)return wait('No hay una tirada nueva pendiente.');
    const {checkPageSource}=await import('/app/packages/page-kit/src/validate.ts');
    if(!checkPageSource(candidate.source).ok)throw Error('El validador nativo rechazó el JSX');
    const excluded=await absentFromNotebook(path.dirname(config.configPath));
    if(entries.some(e=>excluded.has(e.id)) || await fs.readFile(index,'utf8')!==raw || !await db.page.findFirst({where:{...owner,id:pageId,botId,visibility:'private',groupId:null,currentVersion:candidate.baseVersion},select:{id:true}}))return wait('El índice o la Page cambió mientras se preparaba la tirada.');
    const {source,...packet}=candidate;
    const ready={estado:'listo',...packet,redaccion:draft.id,revision:review.id};
    serializePacket(ready);
    return save(ready);
  } catch(error){await wait('No se pudo validar la preparación; se conserva la última edición.');throw error;}
}
