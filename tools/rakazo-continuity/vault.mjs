import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {open} from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { dailyIds } from './solicitudes.mjs';

const pageId='REPLACE_EDITORIAL_PAGE_ID', botId='REPLACE_EDITORIAL_BOT_ID', spaceId='REPLACE_EDITORIAL_SPACE_ID';
const valid=id=>typeof id==='string' && /^\d{10,25}$/.test(id);
export function historicalIds(source){
  const block=source.split('\nconst tinta =',1)[0];
  const rows=block.split('\n').filter(l=>l.startsWith('  historico: '));
  if(rows.length!==1 || !rows[0].endsWith(','))throw Error('Histórico desconocido');
  const today=new Set(dailyIds(block));
  for(const line of block.split('\n').filter(l=>l.trimStart().startsWith('{"seccion":"Análisis · ')))today.add(JSON.parse(line.trim().replace(/,$/,'')).seccion.slice('Análisis · '.length));
  const ids=JSON.parse(rows[0].slice(13,-1)).flatMap(t=>t.fichas.map(f=>f.id));
  if(ids.some(id=>!valid(id))||new Set(ids).size!==ids.length)throw Error('IDs históricos no válidos');
  return new Set(ids.filter(id=>!today.has(id)));
}

export async function privateSelection(db,actor,input){
  const {version,ids}=input;
  if(!actor?.userId||actor.spaceId!==spaceId||input.pageId!==pageId||!Number.isSafeInteger(version)||version<1||!Array.isArray(ids)||ids.length>500||ids.some(id=>!valid(id))||new Set(ids).size!==ids.length)throw Error('Petición de vault no válida');
  const page=await db.page.findFirst({where:{id:pageId,botId,userId:actor.userId,spaceId,visibility:'private',groupId:null,currentVersion:version},select:{versions:{where:{version},take:1,select:{source:true}}}});
  const source=page?.versions[0]?.source;if(!source)throw Error('Actualiza el cuaderno privado');
  const eligible=historicalIds(source);if(ids.some(id=>!eligible.has(id)))throw Error('La selección no es histórica');
  return {source,eligible};
}

export async function manageVault(db,actor,input,root='/data/documentary-supervisor',editorial=false){
  const {action,ids}=input;
  if(!(editorial&&action==='commission')&&!['list','archive','restore','pin','unpin'].includes(action)||!Array.isArray(ids)||((action==='list')!==(ids.length===0)))throw Error('Petición de vault no válida');
  const {eligible}=await privateSelection(db,actor,input);
  const file=path.join(root,'vault.sqlite');await (await open(file,'a',0o600)).close();
  const store=new DatabaseSync(file);
  try{
    store.exec("PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS marks(id TEXT PRIMARY KEY, mark TEXT NOT NULL CHECK(mark IN ('archive','pin')))");
    if(editorial)store.exec('CREATE TABLE IF NOT EXISTS editorial_jobs(id TEXT PRIMARY KEY, nonce TEXT NOT NULL UNIQUE)');
    store.exec(action==='list'?'BEGIN':'BEGIN IMMEDIATE');
    if(action!=='list'){
      const mark=store.prepare('INSERT INTO marks(id,mark) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET mark=excluded.mark');
      const remove=store.prepare('DELETE FROM marks WHERE id=? AND mark=?');
      const get=store.prepare('SELECT mark FROM marks WHERE id=?');
      for(const id of ids){if(editorial){
        if(action==='commission'&&get.get(id)?.mark!=='pin')throw Error('La ficha no está destacada');
        if(action==='pin'||action==='commission')store.prepare('INSERT OR IGNORE INTO editorial_jobs VALUES(?,?)').run(id,'destacado:'+id+':'+randomUUID());
        else if(action==='unpin'||action==='archive')store.prepare('DELETE FROM editorial_jobs WHERE id=?').run(id);
        if(action==='commission')continue;
      }if(action==='pin'&&get.get(id)?.mark==='archive')throw Error('Restaura primero la ficha archivada');if(action==='archive'||action==='pin')mark.run(id,action);else remove.run(id,action==='unpin'?'pin':'archive');}
    }
    const result={archived:[],pinned:[]};for(const {id,mark} of store.prepare('SELECT id,mark FROM marks ORDER BY id').all())if(eligible.has(id))result[mark==='archive'?'archived':'pinned'].push(id);
    if(editorial)result.jobs=store.prepare('SELECT id,nonce FROM editorial_jobs ORDER BY id').all().filter(j=>result.pinned.includes(j.id));
    store.exec('COMMIT');return result;
  }finally{store.close();} // Closing also rolls back an incomplete batch.
}
