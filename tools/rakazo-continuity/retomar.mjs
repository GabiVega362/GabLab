import fs from 'node:fs/promises';
import path from 'node:path';
import {routeDecision,teamReview} from './team.mjs';
// Reconstruct the last reviewed native assignment; never turn a stop, approval wait or failed run into an authorisation.
export async function reviewedCheckpoint(db,owner,config,root,id,receipt){
  const sessions=path.join(root,'sessions');let last;
  for(const s of await fs.readdir(sessions)){const dir=path.join(sessions,s);for(const f of await fs.readdir(dir)){const m=/^deferred-([a-f0-9-]{36})\.json$/.exec(f);if(!m)continue;const file=path.join(dir,f),v=JSON.parse(await fs.readFile(file,'utf8'));if(v.id!==id)continue;const time=(await fs.stat(file)).mtimeMs;if(!last||time>last.time)last={...v,time,assignment:m[1]};}}
  if(last?.reason!=='team_review_deferred')throw Error('La última pausa no es una petición de corrección del revisor.');
  const a=last.assignment,prefix='routine-run:'+owner.userId+':'+a+'-',runs=await db.run.findMany({where:{...owner,clientNonce:{startsWith:prefix}},orderBy:{createdAt:'asc'},select:{id:true,clientNonce:true,botId:true,routineId:true,status:true}});
  const text=async run=>(await db.message.findMany({where:{runId:run.id,role:'bot'},orderBy:{seq:'asc'},select:{blocks:true}})).flatMap(m=>m.blocks.filter(b=>b.kind==='text').map(b=>b.text)).join('\n');
  const match=(r,actor)=>r&&r.botId===actor.id&&r.routineId===actor.routineId&&r.status==='completed';const classify=runs.find(r=>r.clientNonce===prefix+'classify'),end=runs.find(r=>r.id===last.runId);
  if(!match(classify,config.team.Kelsier)||!match(end,config.team.Tindwyl))throw Error('Faltan los recibos originales de reparto y revisión.');
  const route=routeDecision(await text(classify)),review=teamReview(await text(end)),actor=config.team[route.specialist];
  if(review.action!=='revise'||!actor||!runs.some(r=>r.clientNonce===prefix+'investigate'&&match(r,actor)))throw Error('No consta una investigación que el revisor haya devuelto al especialista.');
  const dir=path.join('/data/homes',actor.homeKey,'knowledge/guardados-x/equipo',a),ready=JSON.parse(await fs.readFile(path.join(dir,'ready.json'),'utf8'));
  if(await fs.realpath(dir)!==dir||ready.id!==id||ready.assignment!==a||ready.actor!==route.specialist)throw Error('El paquete no coincide con el expediente.');
  const result=JSON.parse(await fs.readFile(path.join(dir,'resultado.json'),'utf8'));if(result.id!==id||result.assignment!==a||result.estado!=='PARCIAL')throw Error('El dictamen existente no permite este tipo de corrección.');
  const deliveries={};for(const r of runs){const phase=r.clientNonce.slice(prefix.length).split('-')[0];if(r.status==='completed'&&['investigate','classify','correct','supervise'].includes(phase)&&[config.team.Kelsier,actor,config.team.Tindwyl].some(b=>match(r,b)))deliveries[a+'-'+r.clientNonce.slice(prefix.length)]={runId:r.id,botId:r.botId,phase,completed:true};}
  const packet={workspace:'/home/rakazo/knowledge/guardados-x/equipo/'+a,post:'post.json',ficha:'ficha.md',result:'resultado.json'};
  return {id,assignment:a,result:'lotes/resultados-supervisor/'+id+'-'+a+'.json',reservedAt:Date.now(),ownerRequest:receipt,deliveries,team:{route,packet,researched:true,review,correctionPending:true}};
}
