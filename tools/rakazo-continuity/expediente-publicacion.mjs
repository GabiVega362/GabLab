import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
// Inputs are observations of the private page and its native effect, not declarations by a bot.
// Only the holder of this editorial attempt may call save_page after 'send'. After sending,
// reconcile the original attempt; absence of a receipt is not permission to issue another.
export function publicationIntent(page,nextSource,revision,artifactId,runId){
  if(page.visibility!=='private'||!Number.isSafeInteger(page.version)||page.version<1||!revision?.huellas||!artifactId||!runId||!nextSource||nextSource===page.source)throw Error('Intento editorial no válido');
  return {pageId:page.id,base:page.version,before:digest(page.source),after:digest(nextSource),revision,artifactId,runId};
}
export function reconcilePublication(intent,page,effect,sent){
  if(page.id!==intent.pageId||page.visibility!=='private')throw Error('Destino editorial distinto');
  if(page.version===intent.base && digest(page.source)===intent.before && !effect)return sent?{status:'pending'}:{status:'send'};
  // Caller may supply the historic page version saved by this attempt, not a later version.
  if(page.version!==intent.base+1||digest(page.source)!==intent.after)return {status:'conflict'};
  if(!effect || effect.status!=='completed')return {status:'pending'};
  if(effect.kind!=='save_page'||effect.runId!==intent.runId||effect.result?.error||!effect.id||effect.result?.pageId!==page.id||effect.result.version!==page.version)throw Error('Recibo editorial distinto');
  return {status:'confirmed',published:{...intent.revision,pageId:page.id,version:page.version,artifactId:intent.artifactId,recibo:effect.id}};
}
