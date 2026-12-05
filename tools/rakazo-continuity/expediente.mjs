// root must be canonical and protected by the supervisor, not supplied by chat or Page code.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const key=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,120}$/.test(value);
function checkId(id){if(typeof id!=='string'||!/^\d{10,25}$/.test(id))throw Error('ID de expediente no válido')}
async function syncDir(dir){const fd=await fs.open(dir,'r');try{await fd.sync()}finally{await fd.close()}}
async function directory(root,parts,create){
  if(await fs.realpath(root)!==root)throw Error('Raíz no canónica');
  let dir=root;
  for(const part of parts){
    const child=path.join(dir,part);
    if(create){try{await fs.mkdir(child,{mode:0o700});await syncDir(dir)}catch(e){if(e.code!=='EEXIST')throw e}}
    if(!(await fs.lstat(child)).isDirectory())throw Error('Directorio no permitido');
    dir=child;
  }
  return dir;
}
async function read(file){
  const fd=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{if(!(await fd.stat()).isFile())throw Error('Archivo no permitido');return await fd.readFile()}finally{await fd.close()}
}
async function write(file,bytes){
  const fd=await fs.open(file,'wx',0o600);
  try{await fd.writeFile(bytes);await fd.sync()}finally{await fd.close()}
}
async function once(dir,name,data){
  const tmp=path.join(dir,'.'+randomUUID()),target=path.join(dir,name);
  try{
    await write(tmp,JSON.stringify(data));
    try{await fs.link(tmp,target)}catch(e){if(e.code!=='EEXIST')throw e}
    await syncDir(dir);return JSON.parse(await read(target));
  }finally{await fs.rm(tmp,{force:true})}
}
function parts(id,ref){
  checkId(id);
  if(!uuid.test(ref?.asignacion??'')||!key(ref?.runEntrega))throw Error('Referencia de entrega no válida');
  return ['lotes','resultados-supervisor','revisiones',id,ref.asignacion];
}
// With an enrolled production pilot the copy a bot can edit is never the review authority.
export function revisionRoot(config,id){
  if(config.pilotoEncargo?.id!==id)return config.knowledge;
  if(!config.configPath||!path.isAbsolute(config.configPath))throw Error('Sin directorio privado del controlador');
  return path.dirname(config.configPath);
}
// In production only the enrolled ID may opt in. Derived readers take the three pointers
// from the controller ledger, not from a writable research workspace.
export async function operationalItem(config,id,item){
  if(!config.pilotoEncargo)return item;
  const {versionExpediente:ignored,...legacy}=item;
  if(id!==config.pilotoEncargo.id)return legacy;
  const ledger=JSON.parse(await read(path.join(revisionRoot(config,id),'state.json')));
  const managed=ledger.expedientes?.[id];
  return managed?{...legacy,...managed}:legacy;
}
// Both ingress paths must use the same admission-checked generation and owner root.
export async function reserveAssignment(root,id,generation){
  checkId(id);if(!key(generation))throw Error('Generación no válida');
  const dir=await directory(root,['reservas',id],true);
  const saved=await once(dir,generation+'.json',{id,asignacion:randomUUID()});
  if(saved.id!==id||!uuid.test(saved.asignacion))throw Error('Reserva incoherente');
  return saved.asignacion;
}
export async function sealDelivery(root,id,ref,ficha,raw){
  const result=JSON.parse(raw);
  if(!ficha.trim()||result.id!==id||result.assignment!==ref.asignacion)throw Error('Entrega ajena o incompleta');
  const parent=await directory(root,parts(id,ref),true),target=path.join(parent,ref.runEntrega);
  const tmp=await fs.mkdtemp(path.join(parent,'.entrega-'));
  try{
    await write(path.join(tmp,'ficha.md'),ficha);await write(path.join(tmp,'resultado.json'),raw);await syncDir(tmp);
    try{await fs.rename(tmp,target)}catch(e){if(!['EEXIST','ENOTEMPTY'].includes(e.code))throw e}
    await syncDir(parent);
    const pair=await readPair(root,id,ref);
    if(pair.ficha!==ficha||pair.raw!==raw)throw Error('Conflicto con la entrega sellada');
    return {...ref,huellas:pair.huellas};
  }finally{await fs.rm(tmp,{recursive:true,force:true})}
}
async function readPair(root,id,ref){
  const dir=await directory(root,[...parts(id,ref),ref.runEntrega],false);
  const [f,r]=await Promise.all(['ficha.md','resultado.json'].map(n=>read(path.join(dir,n))));
  const huellas={ficha:hash(f),resultado:hash(r)};
  if(ref.huellas&&!isDeepStrictEqual(ref.huellas,huellas))throw Error('Huellas de entrega distintas');
  return {dir,ficha:f.toString(),raw:r.toString(),huellas};
}
export async function recordReview(root,id,ref,decision,reviewRun,team){
  if(!ref.huellas||!['approve','revise','stop'].includes(decision.action)||!decision.reason?.trim()||!key(reviewRun)||
    !team?.routing?.specialist||!team.receipts?.some(r=>r.runId===reviewRun&&r.completed&&r.phase==='supervise')||
    !team.receipts.some(r=>r.runId===ref.runEntrega&&r.completed&&['investigate','correct'].includes(r.phase)))throw Error('Dictamen sin recibos de entrega y revisión');
  const {dir,huellas}=await readPair(root,id,ref);
  const expected={id,...ref,huellas,runRevision:reviewRun,decision,equipo:team};
  const saved=await once(dir,'dictamen.json',expected);
  if(!isDeepStrictEqual(saved,expected))throw Error('Conflicto con el dictamen guardado');
  return saved;
}
// Managed readers never fall back to mtime, even on an integrity error.
export async function acceptedDelivery(root,id,item,team){
  if(item.versionExpediente!==1)throw Error('Versión de expediente no admitida');
  const ref=item.ultimaAceptada;
  if(ref===null)return null;
  if(!ref?.huellas)throw Error('Referencia aceptada incompleta');
  const pair=await readPair(root,id,ref),r=JSON.parse(pair.raw);
  const d=JSON.parse(await read(path.join(pair.dir,'dictamen.json'))),specialist=team[d.equipo?.routing?.specialist];
  if(d.asignacion!==ref.asignacion||d.runEntrega!==ref.runEntrega||d.id!==id||d.decision?.action!=='approve'||
    r.id!==id||r.assignment!==ref.asignacion||!isDeepStrictEqual(d.huellas,pair.huellas)||!specialist||!team.Tindwyl||
    !d.equipo.receipts.some(x=>x.runId===ref.runEntrega&&x.botId===specialist.id&&x.completed&&['correct','investigate'].includes(x.phase))||
    !d.equipo.receipts.some(x=>x.runId===d.runRevision&&x.botId===team.Tindwyl.id&&x.completed&&x.phase==='supervise'))throw Error('Aprobación no verificable');
  return {ficha:pair.ficha,reading:{...r,equipo:{...d.equipo,supervision:d.decision}}};
}
// Persist the exact editorial attempt before save_page. After a restart, do not reconstruct it
// from an index which may already contain a newer accepted correction.
export async function rememberPublication(root,intent){
  if(!key(intent.runId))throw Error('Run editorial no válido');
  const dir=await directory(root,['intentos-editoriales'],true);
  const saved=await once(dir,intent.runId+'.json',intent);
  if(!isDeepStrictEqual(saved,intent))throw Error('Intento editorial distinto');
}
export async function readPublication(root,runId){
  if(!key(runId))throw Error('Run editorial no válido');
  const dir=await directory(root,['intentos-editoriales'],false);
  const saved=JSON.parse(await read(path.join(dir,runId+'.json')));
  if(saved.runId!==runId)throw Error('Intento editorial distinto');
  return saved;
}
