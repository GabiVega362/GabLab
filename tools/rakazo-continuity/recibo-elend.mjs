import fs from 'node:fs/promises';
import path from 'node:path';
import {readPublication,acceptedDelivery} from './expediente.mjs';
import {reconcilePublication} from './expediente-publicacion.mjs';
const botId='REPLACE_EDITORIAL_BOT_ID',routineId='REPLACE_EDITORIAL_ROUTINE_ID',pageId='REPLACE_EDITORIAL_PAGE_ID';
// Only signed-in owner's private Page, checked version, native effect and an actual sealed approval.
// A newer acceptance does not change which study was published by this run.
export async function confirmedPublication(db,owner,root,config,id,runId){
  if(config?.pilotoEncargo?.id!==id||!/^[0-9]{10,25}$/.test(id)||owner.spaceId!==config.spaceId||!owner.userId)throw Error('Piloto editorial fuera de ámbito');
  const intent=await readPublication(root,runId);
  if(intent.pageId!==pageId)throw Error('Page ajena');
  const effectRows=await db.externalEffect.findMany({where:{spaceId:owner.spaceId,runId,kind:'save_page',status:'completed',run:{...owner,botId,routineId,trigger:'routine',thread:{groupId:null}}},select:{id:true,runId:true,kind:true,status:true,result:true}});
  const effect=effectRows.find(e=>e.result?.pageId===pageId&&e.result.version===intent.base+1&&!e.result?.error&&!e.result?.alreadyPublished&&!e.result?.unchanged);
  if(!effect)return {status:'pending'};
  const page=await db.page.findFirst({where:{...owner,id:pageId,botId,groupId:null,visibility:'private'},select:{id:true,visibility:true,versions:{where:{version:effect.result.version},select:{version:true,source:true}}}});
  const saved=page?.versions[0];if(!saved)return {status:'conflict'};
  const confirmation=reconcilePublication(intent,{id:page.id,visibility:page.visibility,...saved},effect,true);if(confirmation.status!=='confirmed')return confirmation;
  const row=saved.source.split('\nconst tinta =',1)[0].split('\n').find(x=>x.startsWith('  historico: '));
  const card=row&&JSON.parse(row.slice(13,-1)).flatMap(g=>g.fichas).find(f=>f.id===id);
  if(!card||card.ficha!==config.webOrigin+'/app/artifacts/'+intent.artifactId)throw Error('Enlace ajeno a la revisión publicada');
  const artifact=await db.artifact.findFirst({where:{...owner,botId,id:intent.artifactId},select:{id:true}});if(!artifact)throw Error('Artifact editorial sin propietario verificable');
  await acceptedDelivery(root,id,{versionExpediente:1,ultimaAceptada:intent.revision},config.team);
  return confirmation;
}
export async function latestPublication(db,owner,root,config,id,previous){
  const names=await fs.readdir(path.join(root,'intentos-editoriales')).catch(e=>{if(e.code==='ENOENT')return [];throw e});let found=previous;
  for(const name of names){if(!/^c[a-z0-9]{8,64}\.json$/.test(name))continue;const runId=name.slice(0,-5);
    const intent=await readPublication(root,runId);if(found&&intent.base+1<=found.version)continue;
    const res=await confirmedPublication(db,owner,root,config,id,runId);if(res.status==='confirmed')found=res.published;
  }return found;
}
