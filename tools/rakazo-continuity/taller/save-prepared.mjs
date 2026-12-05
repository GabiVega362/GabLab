import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {botId,routineId,madridDay,approvedPacket} from './preparar-automatica.mjs';
import {pageId,serializePacket} from './tirada-nativa.mjs';

const digest=source=>createHash('sha256').update(source.trimEnd()).digest('hex');

export function preparedEdits(packet,current,version,day){
  if(packet?.estado!=='listo'||packet.date!==day||packet.args?.pageId!==pageId||!packet.redaccion||!packet.revision)throw Error('Sin tirada aprobada de hoy');
  if(packet.baseVersion!==version||packet.baseSha!==digest(current))throw Error('La Page cambió desde la preparación');
  const edits=packet.args.edits;
  if(!Array.isArray(edits)||!edits.length||edits.length>50)throw Error('Parche editorial inválido');
  let candidate=current;
  for(const {find,replace} of edits){
    if(typeof find!=='string'||!find||typeof replace!=='string'||candidate.split(find).length!==2)throw Error('Ancla editorial no única');
    candidate=candidate.replace(find,()=>replace);
  }
  if(packet.expectedSha!==digest(candidate))throw Error('Huella de tirada distinta al paquete');
  return edits;
}

export async function readPreparedEdits(ctx,page,current){
  const {run,bot,thread}=ctx, day=madridDay();
  const timer=new RegExp(`^routine-timer:${routineId}:${day}T0[56]:30:00\\.000Z$`);
  const late=`routine-run:${run.userId}:elend-publicacion-exacta-${day}-v${page?.currentVersion}`;
  if(run.trigger!=='routine'||run.routineId!==routineId||(!timer.test(run.clientNonce)&&run.clientNonce!==late)||bot.id!==botId||thread.groupId!==null||page?.id!==pageId||page.botId!==bot.id||page.userId!==run.userId||page.spaceId!==run.spaceId||page.groupId!==null||page.visibility!=='private')throw Error('Fuera de la rutina privada de Elend');
  const fh=await fs.open(approvedPacket,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let packet;
  try {
    const stat=await fh.stat();
    if(!stat.isFile()||stat.size>32000||(stat.mode&0o077)!==0)throw Error('Archivo editorial no válido');
    const bytes=Buffer.alloc(32001);
    const {bytesRead}=await fh.read(bytes);
    if(bytesRead!==stat.size)throw Error('Archivo editorial cambió durante la lectura');
    packet=JSON.parse(bytes.toString('utf8',0,bytesRead));
  }finally{await fh.close();}
  serializePacket(packet);
  return preparedEdits(packet,current,page.currentVersion,day);
}
