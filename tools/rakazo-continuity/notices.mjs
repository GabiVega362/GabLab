import fs from 'node:fs/promises';
import path from 'node:path';

// Only disclose documentary metadata, never the contents or URLs of another conversation.
export function waitingNotice(run, names, active, isTeamRoutine) {
  const name = names.get(run.botId);
  if (!name || !/^waiting_/.test(run.status)) return null;
  const receipt = Object.values(active?.deliveries ?? {}).some(d => d.runId === run.id);
  if (active && !receipt && !isTeamRoutine) return null; // not necessarily blocking this assignment
  const context = receipt ? `Ficha ${active.id}` : isTeamRoutine ? 'Rutina documental' : 'Antes del siguiente reparto';
  return `${context}: ${name} espera una decisión en su chat (${run.status}). [Abrir el chat de ${name}](/app/${run.botId}). La solicitud original sigue allí; este aviso no concede permisos.`;
}

export function closure(items, allowed, result, deferred) {
  const open = [], count = { COMPLETA: 0, PARCIAL: 0, PENDIENTE: 0, BLOQUEADA: 0 };
  for (const id of allowed) {
    const state = items[id]?.estado;
    if (!Object.hasOwn(count, state)) throw Error('Unknown documentary status');
    count[state]++;
    if (state !== 'COMPLETA') open.push(`${id}: ${state}${deferred.includes(id) ? ' (aplazada)' : ''}`);
  }
  return `Balance del controlador · ${result.reason}. Archivo: ${count.COMPLETA} completas, ${count.PARCIAL} parciales, ${count.PENDIENTE} pendientes y ${count.BLOQUEADA} bloqueadas. No son altas de este ciclo.` + (open.length ? `\nSiguen abiertas:\n${open.join('\n')}` : '\nNo quedan fichas abiertas.');
}

export async function observe(db, owner, config, root, session, final = null, announce = false) {
  const read = async p => JSON.parse(await fs.readFile(p,'utf8'));
  const ledger = await read(path.join(root,'state.json'));
  const actors = Object.values(config.team);
  const names = new Map(Object.entries(config.team).map(([name,b])=>[b.id,name]));
  const thread = await db.thread.findFirstOrThrow({where:{...owner,botId:config.team.Kelsier.id,groupId:null},select:{id:true}});
  const {createThreadMessage} = await import('/app/packages/db/src/threads/messages.ts');
  const send = async (key,text) => {
    const nonce='documentary-notice:'+key;
    const lookup=()=>db.message.findFirst({where:{threadId:thread.id,clientNonce:nonce},select:{id:true}});
    if(await lookup())return;
    try {await createThreadMessage(db,{threadId:thread.id,role:'system',blocks:[{kind:'text',text}],markUnread:true,clientNonce:nonce});}
    catch(e){if(e.code!=='P2002'||!await lookup())throw e;}
  };
  if (announce && !final) await send('start:'+session,`Seguimiento documental activo. ${ledger.active ? 'Ficha ahora asignada: '+ledger.active.id+'.' : 'Sin ficha asignada en este momento.'} Avisaré aquí de las esperas detectadas y del resultado del ciclo. Las solicitudes se responden en el chat del especialista.`);
  const dir=path.join(root,'sessions',session), file=path.join(dir,'notified-waits.json');
  const opened=await read(file).catch(e=>{if(e.code==='ENOENT')return {};throw e;});
  const runs=await db.run.findMany({where:{...owner,botId:{in:[...names.keys()]},OR:[{status:{startsWith:'waiting_'}},{id:{in:Object.keys(opened)}}]},select:{id:true,status:true,botId:true,routineId:true}});
  let dirty=false;
  for(const r of runs){
    const parked = Object.values(ledger.parked ?? {}).find(a=>a.waiting?.runId===r.id);
    const notice=waitingNotice(r,names,parked ?? ledger.active,actors.some(b=>b.routineId===r.routineId));
    if(notice&&!opened[r.id]){await send('wait:'+r.id,notice);opened[r.id]=true;dirty=true;}
    if(opened[r.id]&&!r.status.startsWith('waiting_')){await send('end-wait:'+r.id,`La espera de ${names.get(r.botId)} ha terminado. Estado del encargo: ${r.status}. Esto por sí solo no completa la ficha.`);delete opened[r.id];dirty=true;}
  }
  if(dirty){await fs.writeFile(file+'.tmp',JSON.stringify(opened),{mode:0o600});await fs.rename(file+'.tmp',file);}
  if(final){const index=await read(path.join(config.knowledge,'indice.json')); await send('end:'+session,closure(index.items,config.allowedIds,final,ledger.deferred));}
}
