// The private cuaderno can prioritise an already eligible bookmark, never authorise a new target.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {spawn} from 'node:child_process';
const running=new Set();

const pageId = 'REPLACE_EDITORIAL_PAGE_ID', botId = 'REPLACE_EDITORIAL_BOT_ID';
const validId = id => typeof id === 'string' && /^\d{10,25}$/.test(id);
const load = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const missing = (err, fallback) => { if (err.code === 'ENOENT') return fallback; throw err; };

export function dailyIds(source) {
  const lines = source.split('const tinta =', 1)[0].split('\n').filter(l => l.trimStart().startsWith('{"seccion":"Todos los guardados nuevos",'));
  if (lines.length !== 1) throw Error('Unrecognised edition');
  const { enlaces } = JSON.parse(lines[0].trim().replace(/,$/, ''));
  return enlaces.slice(0,-1).map(l => { const id = /^https:\/\/x\.com\/i\/status\/(\d{10,25})$/.exec(l.url)?.[1]; if (!id) throw Error('Invalid edition link'); return id; });
}

// actor is supplied by Rakazo's authenticated procedure, never by the Page or its query string.
export async function requestStudy(db, actor, input, root = '/data/documentary-supervisor') {
  if (!actor?.userId || !actor.spaceId || input?.pageId !== pageId || !validId(input.bookmarkId) || !Number.isSafeInteger(input.version) || input.version < 1) throw Error('Invalid study request');
  const config = await load(path.join(root,'config.json'));
  const id = input.bookmarkId;
  if (config.studyRequests !== true || config.spaceId !== actor.spaceId || !config.allowedIds.includes(id)) throw Error('Study unavailable');
  const page = await db.page.findFirst({where:{id:pageId,botId,userId:actor.userId,spaceId:actor.spaceId,visibility:'private',groupId:null},select:{versions:{orderBy:{version:'desc'},take:1,select:{version:true,source:true}}}});
  const edition = page?.versions[0];
  if (!edition || edition.version !== input.version || !dailyIds(edition.source).includes(id)) throw Error('Study unavailable in this edition');
  const index = await load(path.join(config.knowledge,'indice.json'));
  const state = index.items[id]?.estado;
  const ledger = await load(path.join(root,'state.json'));
  if (state === 'COMPLETA') return {status:'completed'};
  if (ledger.active?.id === id || ledger.parked?.[id]) return {status:'in_progress'};
  if (!['PENDIENTE','PARCIAL'].includes(state) || ledger.incidents?.[id]) return {status:'not_eligible'};
  if(ledger.deferred?.includes(id)){
    if(config.resumeReviewed!==true)return {status:'not_eligible'};
    const {reviewedCheckpoint}=await import('./retomar.mjs');
    try{await reviewedCheckpoint(db,actor,config,root,id,'preflight')}catch{return {status:'not_eligible'}}
  }else if(state==='PARCIAL'&&!ledger.continuations?.[id])return {status:'not_eligible'};
  const dir = path.join(root,'solicitudes');
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  const tmp = path.join(dir,'.'+randomUUID()), target = path.join(dir,id+'.json');
  const request = {receipt:randomUUID(),pageId,version:edition.version,bookmarkId:id};
  try {
    await fs.writeFile(tmp,JSON.stringify(request),{mode:0o600,flag:'wx',flush:true});
    // Publish complete bytes exclusively. Racing clicks can only return the winning receipt.
    try { await fs.link(tmp,target); } catch (err) { if (err.code !== 'EEXIST') throw err; }
    const saved = await load(target);
    if (saved.pageId !== pageId || saved.bookmarkId !== id || typeof saved.receipt !== 'string' || !/^[a-f0-9-]{36}$/.test(saved.receipt)) throw Error('Invalid saved request');
    if(ledger.requestReceipts?.[id]===saved.receipt && ledger.deferred?.includes(id))return {status:'not_eligible'};
    if(root==='/data/documentary-supervisor' && !running.has(id) && ledger.requestReceipts?.[id]!==saved.receipt){
      if(ledger.active || await fs.stat(path.join(root,'lock')).then(()=>true).catch(e=>missing(e,false))) throw Error('El supervisor está ocupado. Conserva la solicitud y vuelve a confirmarla cuando termine.');
      const log=await fs.open(path.join(dir,id+'.log'),'a',0o600);
      try {const child=spawn(process.execPath,['--import','tsx',path.join(root,'supervisor.mjs'),path.join(root,'config.json'),id],{cwd:'/app/apps/api',stdio:['ignore',log.fd,log.fd]});running.add(id);child.once('exit',()=>running.delete(id));child.once('error',()=>running.delete(id));}finally{await log.close()}
    }
    return {status:'requested',receipt:saved.receipt};
  } finally { await fs.rm(tmp,{force:true}); }
}

export async function requestedCandidates(root,eligible) {
  const files = await fs.readdir(path.join(root,'solicitudes')).catch(err=>missing(err,[]));
  const requested = new Set(files);
  return eligible.filter(({id,state})=>state === 'PENDIENTE' && requested.has(id+'.json'));
}
