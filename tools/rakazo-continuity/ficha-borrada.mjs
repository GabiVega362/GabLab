// Only the derived ficha is withdrawn. Admissions, raw X responses and shared sources stay intact.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {privateSelection} from './vault.mjs';
import {cohort} from './vault-corte.mjs';
const rootDir='/data/documentary-supervisor',pageId='REPLACE_EDITORIAL_PAGE_ID',editor='REPLACE_EDITORIAL_BOT_ID';
const cut='6af442e8de2b69160ff1de9237b94cc2bb091fe9a7b61cae33b5b1bbe0d2e653',valid=id=>typeof id==='string'&&/^\d{10,25}$/.test(id);
const json=async p=>JSON.parse(await fs.readFile(p,'utf8')),hash=b=>createHash('sha256').update(b).digest('hex');
async function registry(root){const r=await json(path.join(root,'fichas-borradas.json'));if(r.format!==1||(r.hidden!==undefined&&(!Array.isArray(r.hidden)||!r.hidden.every(valid)))||!Array.isArray(r.done)||!r.done.every(valid)||!(r.pending===null||(Array.isArray(r.pending?.jobs)&&r.pending.jobs.every(j=>valid(j.id)))))throw Error('Registro de fichas no válido');return r}
export async function withdrawn(root=rootDir){if(!root)return new Set();const r=await registry(root);return new Set([...r.done,...(r.pending?.jobs??[]).map(j=>j.id)])}
// Notebook visibility is independent of deleting the underlying study.
export async function absentFromNotebook(root=rootDir){const r=await registry(root);return new Set([...r.done,...(r.pending?.jobs??[]).map(j=>j.id),...(r.hidden??[])])}
async function save(root,r){const file=path.join(root,'fichas-borradas.json'),tmp=file+'.'+randomUUID();try{await fs.writeFile(tmp,JSON.stringify(r)+'\n',{mode:0o600,flag:'wx',flush:true});await fs.rename(tmp,file);const fd=await fs.open(root);try{await fd.sync()}finally{await fd.close()}}finally{await fs.rm(tmp,{force:true})}}
export async function serialize(root,name,fn){const dir=path.join(root,name);try{await fs.mkdir(dir,{mode:0o700})}catch(e){if(e.code==='EEXIST')throw Error('Hay otra operación en curso. Reintenta más tarde.');throw e}try{return await fn()}finally{await fs.rmdir(dir)}}
const ownerOf=a=>({userId:a.userId,spaceId:a.spaceId});
async function fileState(k,id){const dir=path.join(k,'fichas'),p=path.join(dir,id+'.md');if(await fs.realpath(dir)!==dir)throw Error('Ruta de ficha no verificable');const st=await fs.lstat(p).catch(e=>{if(e.code==='ENOENT')return null;throw e});if(!st)return null;if(!st.isFile()||st.nlink!==1||st.size>8*1024*1024)throw Error('Ficha compartida o no verificable');return {ino:st.ino,dev:st.dev,hash:hash(await fs.readFile(p))}}
async function files(db,actor,c,id){const names=['estudio-'+id+'.md','guardado-'+id+'-ficha.md'];const rows=await db.artifact.findMany({where:{...ownerOf(actor),name:{in:names},groupId:null},select:{id:true,rootArtifactId:true,name:true,botId:true,storageKey:true,mimeType:true,clientNonce:true},orderBy:{id:'asc'}});const roots=[...new Set(rows.map(r=>r.rootArtifactId??r.id))].sort();
  const bots=Object.values(c.team).map(a=>a.id);for(const r of rows)if(!(r.name===names[0]?r.botId===editor:bots.includes(r.botId))||r.mimeType!=='text/markdown'||!r.clientNonce?.startsWith('research-pages:'+r.botId+':')||!/^[-\w]+$/.test(r.storageKey))throw Error('Archivo sin procedencia documental verificable');
  if(roots.length){const count=await db.artifact.count({where:{spaceId:actor.spaceId,OR:[{id:{in:roots}},{rootArtifactId:{in:roots}},{storageKey:{in:rows.map(r=>r.storageKey)}}]}});if(count!==rows.length||new Set(rows.map(r=>r.storageKey)).size!==rows.length||roots.some(id=>!rows.some(r=>r.id===id)))throw Error('Familia de archivos compartida o incompleta')}
  return rows.map(({id,rootArtifactId,storageKey})=>({id,root:rootArtifactId??id,key:storageKey}));}
async function nativeRemove(db,actor,id,expected){
  const {deleteArtifactFamily}=await import('/app/apps/api/src/content/artifacts.ts'),{createArtifactStore}=await import('/app/packages/adapters/src/storage/artifact-store-factory.ts'),{withResolvedArtifactVersion}=await import('/app/packages/db/src/artifacts/artifact-versions.ts');
  const root=await db.artifact.findFirstOrThrow({where:{...ownerOf(actor),id,groupId:null},select:{name:true,spaceId:true,botId:true,groupId:true}});
  // Hold Rakazo's own upload/version lock while rechecking and removing the confirmed members.
  await withResolvedArtifactVersion(db,root,async tx=>{
    const members=await tx.artifact.findMany({where:{spaceId:actor.spaceId,OR:[{id},{rootArtifactId:id}]},select:{id:true,storageKey:true}});
    if(members.length!==expected.length||members.some(m=>!expected.some(e=>e.id===m.id&&e.key===m.storageKey)))throw Error('Cambió la familia de archivos confirmada');
    const prisma={artifact:tx.artifact,$transaction:fn=>fn(tx)};
    await deleteArtifactFamily({prisma,artifacts:createArtifactStore('/data',db)},actor,{familyId:id});
  });
}
export async function fichaAction(db,actor,input,root=rootDir,cutHash=cut,remove=nativeRemove){
  const {action,ids,version}=input;if(!['list','check','confirm','resume','hide'].includes(action)||!Array.isArray(ids)||ids.length>500||!ids.every(valid)||new Set(ids).size!==ids.length||(['list','resume'].includes(action)!==(ids.length===0)))throw Error('Petición de ficha no válida');
  const response=(status,reason='',token='',pending=[])=>({status,reason,token,pending});
  if(action==='hide')return serialize(root,'ficha-editor.lock',async()=>{
    await privateSelection(db,actor,input);
    const r=await registry(root),hidden=new Set(r.hidden??[]);
    if(ids.some(id=>!hidden.has(id))){r.hidden=[...new Set([...hidden,...ids])];await save(root,r)}
    return response('done');
  });
  await privateSelection(db,actor,{...input,ids:[]});
  if(action==='list'){const r=await registry(root);return response('list','','',r.pending?.jobs.map(j=>j.id)??[])}
  async function perform(){const r=await registry(root),c=await json(path.join(root,'config.json'));if(c.spaceId!==actor.spaceId||!path.isAbsolute(c.knowledge)||await fs.realpath(c.knowledge)!==c.knowledge)throw Error('Archivo no verificable');
    const k=c.knowledge;await privateSelection(db,actor,{...input,ids:action==='resume'?[]:ids});
    if(r.pending&&action!=='resume')return response('blocked','Hay un borrado confirmado sin terminar. Usa «Completar borrado».');if(action==='resume'&&!r.pending)return response('done');
    const chosen=r.pending?.jobs.map(j=>j.id)??[...ids].sort();const guard=await cohort(root,actor,pageId,chosen,cutHash);if(guard.legacy)return response('blocked','La selección contiene fichas anteriores al corte. Se conservan.');
    const index=(await json(path.join(k,'indice.json'))).items,disc=await json(path.join(root,'discovery-runs.json')),s=await json(path.join(root,'state.json'));
    if(chosen.some(id=>id===c.pilotoEncargo?.id||index[id]?.versionExpediente!==undefined||s.active?.id===id||s.parked?.[id]||s.incidents?.[id]))return response('blocked','Hay un expediente gestionado, activo o con incidencia en la selección.');
    if(!c.discoveryRoutineId||!c.worker?.id||chosen.some(id=>!index[id]||index[id].estado!=='COMPLETA'||index[id].ficha!=='fichas/'+id+'.md'||!c.allowedIds.includes(id)||Object.entries(index).some(([other,item])=>other!==id&&item.ficha===index[id].ficha)||disc[index[id].lote]?.status!=='applied'||!disc[index[id].lote].admitted.includes(id)))return response('blocked','No consta un alta nueva completa con ficha individual.');
    const runs=[...new Set(chosen.map(id=>index[id].lote))];if(await db.run.count({where:{...ownerOf(actor),id:{in:runs},routineId:c.discoveryRoutineId,botId:c.worker.id,status:'completed',createdAt:{gt:new Date(guard.at)}}})!==runs.length)return response('blocked','No se pudo verificar la admisión posterior al corte.');
    if(await db.run.count({where:{...ownerOf(actor),botId:{in:[editor,...Object.values(c.team).map(a=>a.id)]},status:{notIn:['completed','failed','cancelled']}}}))return response('blocked','El equipo está trabajando. Reintenta cuando termine.');
    if(!r.pending){if(chosen.some(id=>r.done.includes(id)))return response('blocked','La ficha ya está borrada. Actualiza el cuaderno.');const jobs=[];
      for(const id of chosen){const file=await fileState(k,id),art=await files(db,actor,c,id);if(!file||!art.length)return response('blocked','Falta la ficha o su archivo privado verificable.');jobs.push({id,file,art})}
      // A card must point into its own verified family; a shared link is not ours to revoke.
      const {source}=await privateSelection(db,actor,input),line=source.split('\n').find(l=>l.startsWith('  historico: '));const cards=JSON.parse(line.slice(13,-1)).flatMap(g=>g.fichas);
      for(const j of jobs){const urls=new Set(j.art.map(a=>c.webOrigin+'/app/artifacts/'+a.id));if(!urls.has(cards.find(f=>f.id===j.id)?.ficha)||cards.some(f=>f.id!==j.id&&urls.has(f.ficha)))return response('blocked','El enlace pertenece a otra ficha o es compartido.')}
      const token=hash(JSON.stringify([ownerOf(actor),version,jobs]));if(action==='check')return response('ready','',token);if(input.token!==token)return response('blocked','La selección ha cambiado. Revísala antes de confirmar.');r.pending={jobs};await save(root,r);
    }
    for(const j of r.pending.jobs){const current=await files(db,actor,c,j.id);if(current.some(a=>!j.art.some(b=>a.id===b.id&&a.root===b.root&&a.key===b.key)))throw Error('El archivo cambió tras la confirmación');const actual=await fileState(k,j.id);if(actual&&JSON.stringify(actual)!==JSON.stringify(j.file))throw Error('La ficha cambió tras la confirmación');
      for(const family of new Set(current.map(a=>a.root)))await remove(db,actor,family,current.filter(a=>a.root===family));if((await files(db,actor,c,j.id)).length)throw Error('El estudio aún está disponible');if(actual)await fs.unlink(path.join(k,'fichas',j.id+'.md'));
    }
    r.done=[...new Set([...r.done,...chosen])];r.pending=null;await save(root,r);return response('done');
  }
  if(action==='check')return perform();return serialize(root,'lock',()=>serialize(root,'ficha-editor.lock',perform));
}
export async function currentNotebook(page,root=rootDir){if(page.id!==pageId||page.version!==page.currentVersion||page.visibility!=='private')return page;const gone=await absentFromNotebook(root);if(!gone.size)return page;const lines=page.code.split('\n'),at=lines.findIndex(l=>l.startsWith('  historico: '));if(at<0)throw Error('Formato del cuaderno no verificable');const groups=JSON.parse(lines[at].slice(13,-1));for(const g of groups)g.fichas=g.fichas.filter(f=>!gone.has(f.id));lines[at]='  historico: '+JSON.stringify(groups).replaceAll('<','\\u003c')+',';return {...page,code:lines.join('\n')};}
