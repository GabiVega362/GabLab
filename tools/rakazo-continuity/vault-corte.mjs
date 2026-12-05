// Installed once under the controller lock. No titles, sources, marks or investigation metadata.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
const file='vault-corte-altas.json';
const valid=id=>typeof id==='string'&&/^\d{10,25}$/.test(id);
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
export async function sealCut(root,owner,pageId,pageVersion){
  if(!owner?.userId||!owner.spaceId||!pageId||!Number.isSafeInteger(pageVersion)||pageVersion<1)throw Error('Ámbito de corte no válido');
  const lock=path.join(root,'lock');await fs.mkdir(lock,{mode:0o700});
  const tmp=path.join(root,'.vault-cut-'+randomUUID());
  try{
    const cfg=await read(path.join(root,'config.json'));if(cfg.spaceId!==owner.spaceId)throw Error('Space distinto');
    const index=await read(path.join(cfg.knowledge,'indice.json')),seen=await read(path.join(cfg.knowledge,'control-novedades.json')),disc=await read(path.join(root,'discovery-runs.json'));
    const ids=Object.keys(index.items).sort();if(!ids.length||!ids.every(valid))throw Error('Índice no verificable');
    for(const list of [cfg.allowedIds,seen.seen_ids])if(!Array.isArray(list)||JSON.stringify([...list].sort())!==JSON.stringify(ids))throw Error('Admisión e índice distintos');
    const known=new Set(ids);for(const r of Object.values(disc)){if(r.status==='no_query')continue;if(r.status!=='applied'||!Array.isArray(r.admitted)||r.admitted.some(id=>!known.has(id)))throw Error('Descubrimiento no conciliado')}
    const cut={format:1,owner:owner.userId,space:owner.spaceId,pageId,pageVersion,at:new Date().toISOString(),ids};const bytes=JSON.stringify(cut)+'\n';
    await fs.writeFile(tmp,bytes,{flag:'wx',mode:0o400,flush:true});await fs.link(tmp,path.join(root,file));const fd=await fs.open(root,'r');try{await fd.sync()}finally{await fd.close()}
    return {count:ids.length,at:cut.at,hash:createHash('sha256').update(bytes).digest('hex')};
  }finally{try{await fs.rm(tmp,{force:true})}finally{await fs.rmdir(lock)}}
}
// Absence from the baseline is not proof of a new admission (e.g. after a partial restore).
export async function newAdmissionIssues(db,actor,cfg,index,disc,ids,at){
  const groups=new Map(),unverified=new Set(ids);
  for(const id of ids){const run=index[id]?.lote;if(typeof run!=='string'||!Array.isArray(disc[run]?.admitted)||disc[run].status!=='applied'||!disc[run].admitted.includes(id))continue;
    if(!groups.has(run))groups.set(run,[]);groups.get(run).push(id)}
  const issues=[];
  if(groups.size && cfg.discoveryRoutineId && cfg.worker?.id){
    const runs=await db.run.findMany({where:{userId:actor.userId,spaceId:actor.spaceId,botId:cfg.worker.id,routineId:cfg.discoveryRoutineId,status:'completed',createdAt:{gt:new Date(at)},id:{in:[...groups.keys()]}},select:{id:true}});
    const counts=new Map((runs.length?await db.externalEffect.groupBy({by:['runId'],where:{spaceId:actor.spaceId,runId:{in:runs.map(r=>r.id)},kind:'mcp__x-guardados-composio__X_MCP_GET_USERS_BOOKMARKS',status:'completed'},_count:{_all:true}}):[]).map(r=>[r.runId,r._count._all]));
    for(const {id:run} of runs){const selected=groups.get(run);for(const id of selected)unverified.delete(id);
      // Even if there was only one admission, its raw response can also include older guardados.
      const effects=counts.get(run)??0;
      if(effects)issues.push(`Alta posterior al corte: el lote ${run} conserva ${effects} respuesta(s) original(es) de X. Hay que separar el contenido de la selección sin borrar las pruebas de otros guardados.`);
      else issues.push(`No se puede conciliar la respuesta de descubrimiento del lote ${run}.`);
    }
  }
  if(unverified.size)issues.unshift(`No hay una admisión posterior al corte verificada para ${unverified.size} ficha(s). La ausencia en el archivo anterior no autoriza el borrado.`);
  return issues;
}
export async function cohort(root,actor,pageId,ids,hash){
  const p=path.join(root,file);if(await fs.realpath(p)!==p)throw Error('Corte de altas no verificable');const bytes=await fs.readFile(p);
  if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Cambió el corte de altas');
  const c=JSON.parse(bytes);if(c.format!==1||c.owner!==actor.userId||c.space!==actor.spaceId||c.pageId!==pageId||!Array.isArray(c.ids)||!c.ids.every(valid))throw Error('Ámbito del corte no verificable');
  const legacy=new Set(c.ids);return {legacy:ids.filter(id=>legacy.has(id)).length,newIds:ids.filter(id=>!legacy.has(id)),at:c.at};
}
