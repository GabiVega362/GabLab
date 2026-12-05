import fs from 'node:fs/promises';
import {acceptedDelivery,revisionRoot,operationalItem} from './expediente.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { bookmarkArticles, verifyArticleArchive } from './supervisor.mjs';
import { artifact } from './pages.mjs';
import { dispatchRoutine } from './routine.mjs';

const hash = x => createHash('sha256').update(x).digest('hex');
const read = async p => JSON.parse(await fs.readFile(p, 'utf8'));
const anchor = ' <Section heading="Versión previa conservada · consulta histórica"';
const begin = ' {/* gablab:cafe-articles:start */}\n', end = ' {/* gablab:cafe-articles:end */}\n';
export const cafePageId = 'REPLACE_CAFE_PAGE_ID';
export function cafePatch(source, rows) {
  const header = begin + ' <Section heading="Artículos de X" collapsible defaultOpen={false}>\n' +
    ' <Text>Verde: artículo íntegramente estudiado y revisado. Las demás entradas no tienen ese estudio acreditado.</Text>\n { [\n';
  const footer = ' ].map(([id,title,href,complete]) => <div key={id} id={\'articulo-x-\'+id}><TextLink href={href}>{title}</TextLink>{complete && <Status tone="success">Estudio completo revisado</Status>}</div>)}\n </Section>\n' + end;
  const line = row => ' '+JSON.stringify(row).replaceAll('<', '\\u003c')+',\n';
  const before = source.indexOf(begin), after = source.indexOf(end);
  if (source.split(anchor).length!==2 || (before>=0 && source.split(begin).length!==2) || (after>=0 && source.split(end).length!==2)) throw Error('Café article anchor is not unique');
  if(before===-1 && after===-1) {
    const replace=header+rows.map(line).join('')+footer+anchor;
    return {source:source.replace(anchor,()=>replace),edits:[{find:anchor,replace}]};
  }
  const segment=source.slice(before,after+end.length);
  if(before<0 || after<0 || !segment.startsWith(header) || !segment.endsWith(footer) || !source.slice(after+end.length).startsWith(anchor)) throw Error('Café article block has unexpected boundaries');
  const stored=segment.slice(header.length,-footer.length);
  const previous=new Map(stored.split('\n').filter(Boolean).map(s=>{const row=JSON.parse(s.slice(1,-1));if(line(row)!==s+'\n')throw Error('Café article line was edited');return [row[0],s+'\n'];}));
  const edits=[],append=[];
  for(const row of rows){const find=previous.get(row[0]),replace=line(row);if(!find)append.push(replace);else if(find!==replace)edits.push({find,replace});previous.delete(row[0]);}
  if(previous.size)throw Error('Café refresh would remove existing rows');
  if(append.length)edits.push({find:footer,replace:append.join('')+footer});
  let next=source;
  for(const {find,replace} of edits){if(next.split(find).length!==2)throw Error('Café article edit does not match exactly once');next=next.replace(find,()=>replace);}
  return {source:next,edits};
}

async function completedArticle(db, owner, config, id, knowledge, reading, ids) {
  const team = reading?.equipo, specialist = config.team[team?.routing?.specialist];
  if (reading?.estado !== 'COMPLETA' || !specialist || team.supervision?.action !== 'approve') return false;
  const native = async (actor, phases) => {
    for (const receipt of team.receipts ?? []) {
      if (!receipt.completed || receipt.botId!==actor.id || !phases.includes(receipt.phase)) continue;
      const run=await db.run.findFirst({where:{...owner,botId:actor.id,routineId:actor.routineId,id:receipt.runId,status:'completed',clientNonce:{startsWith:'routine-run:'+owner.userId+':'+reading.assignment+'-'}},select:{id:true}});
      if (run) return true;
    }
    return false;
  };
  for (const url of ids) {
    const entry=reading.fuentes.find(x=>x.url===url && x.cobertura==='completa' && typeof x.recibo_articulo==='string');
    if (!entry) return false;
    const verified=await verifyArticleArchive(knowledge,id,entry.recibo_articulo);
    if (verified.url!==url) return false;
  }
  return ids.length>0 && await native(specialist,['investigate','correct']) && await native(config.team.Tindwyl,['supervise']);
}

export async function cafeRows(db, owner, config) {
  const knowledge=await fs.realpath(config.knowledge), index=(await read(path.join(knowledge,'indice.json'))).items;
  const dir=path.join(knowledge,'lotes/resultados-supervisor');
  const recent=new Map();
  for(const file of await fs.readdir(dir)) if (/^\d{10,25}-.+\.json$/.test(file)) {
    const filename=path.join(dir,file), stat=await fs.stat(filename), id=file.split('-')[0];
    if (stat.mtimeMs >= (recent.get(id)?.time??0)) recent.set(id,{filename,time:stat.mtimeMs});
  }
  const rows=[];
  const withdrawnIds=await (await import("./ficha-borrada.mjs")).withdrawn(path.dirname(config.configPath));
  for (const [id,storedItem] of Object.entries(index)) {
    if(withdrawnIds.has(id))continue;
    const item=await operationalItem(config,id,storedItem);
    if(!/^\d{10,25}$/.test(id))throw Error('Invalid Café bookmark ID');
    const post=await read(path.join(knowledge,item.post)), sources=await fs.readdir(path.join(knowledge,'fuentes',id)).catch(e=>{if(e.code==='ENOENT')return [];throw e});
    const articles=bookmarkArticles(post);
    const urls=new Set(articles.map(a=>a.id?'https://x.com/i/article/'+a.id:'https://x.com/i/status/'+a.postId));
    for(const file of sources) {
      const m=file.match(/^articulo-(\d+)-api-x(?:\.(?:txt|json)|-.*-lectura\.json)$/);
      if(m && !articles.some(a=>a.key===m[1])) urls.add(m[1]===id?'https://x.com/i/status/'+id:'https://x.com/i/article/'+m[1]);
    }
    if (!urls.size) continue;
    const managed=item.versionExpediente!==undefined;
    const accepted=managed?await acceptedDelivery(revisionRoot(config,id),id,item,config.team):null;
    const reading=managed?accepted?.reading:recent.has(id)?await read(recent.get(id).filename):null;
    const complete=item.estado==='COMPLETA'&&await completedArticle(db,owner,config,id,knowledge,reading,[...urls]);
    const doc=managed?(accepted?.ficha??''):await fs.readFile(path.join(knowledge,item.ficha),'utf8');
    const title=reading?.equipo?.routing?.titulo??post.article?.title??post.article_title?.title??(post.includes?.posts??post.includes?.tweets??[]).find(p=>articles.some(a=>a.postId===p.id))?.article?.title??doc.match(/^# (.+)$/m)?.[1]??'Guardado de X';
    let href='https://x.com/i/status/'+id;
    if (complete) {
      const file=await artifact(db,owner,config.team[reading.equipo.routing.specialist].id,'guardado-'+id+'-ficha.md','text/markdown',Buffer.from(doc));
      href=config.webOrigin+'/app/artifacts/'+file.id;
    }
    rows.push([id,title.slice(0,140),href,complete]);
  }
  return rows;
}

export async function refreshCafe(db, owner, config, rows) {
  const actor=config.team.Kelsier, root=path.dirname(config.configPath);
  const page=await db.page.findFirstOrThrow({where:{...owner,id:cafePageId,botId:actor.id,visibility:'private',groupId:null},include:{versions:{orderBy:{version:'desc'},take:1}}});
  const current=page.versions[0].source;
  const {source,edits}=cafePatch(current,rows??await cafeRows(db,owner,config));
  if(!edits.length)return {pageId:page.id,version:page.currentVersion,unchanged:true};
  const {checkPageSource}=await import('/app/packages/page-kit/src/validate.ts');
  const check=checkPageSource(source);if(!check.ok)throw Error(check.errors.join('; '));
  const json=JSON.stringify({pageId:page.id,edits});
  if(json.length>=11000)throw Error('Café edit would exceed the native read limit');
  const dir=path.join(root,'presentations'), workspace='/home/rakazo/knowledge/guardados-x/presentaciones';
  const home='/data/homes/'+actor.homeKey+'/knowledge/guardados-x/presentaciones';
  await fs.mkdir(home,{recursive:true,mode:0o700});await fs.mkdir(dir,{recursive:true,mode:0o700});
  const key=hash(json), file='cafe-'+key+'.json', backup=path.join(dir,'cafe-before-'+hash(current)+'.jsx');
  for(const [p,bytes] of [[backup,current],[path.join(home,file),json]]) {
    try{await fs.writeFile(p,bytes,{mode:0o600,flag:'wx'});}catch(e){if(e.code!=='EEXIST'||await fs.readFile(p,'utf8')!==bytes)throw e;}
  }
  const nonce='present-cafe-'+key;
  const prior=await db.run.findFirst({where:{...owner,botId:actor.id,routineId:actor.routineId,clientNonce:'routine-run:'+owner.userId+':'+nonce},select:{id:true,status:true}});
  if(prior && ['completed','failed','cancelled'].includes(prior.status))throw Error('Café native publication did not apply: '+prior.id+' '+prior.status);
  const pending=prior??await dispatchRoutine(db,owner,actor.routineId,actor.id,nonce,{phase:'present_cafe',workspace,file,pageId:page.id});
  return {pageId:page.id,previousVersion:page.currentVersion,expected:hash(source),backup,runId:pending.id};
}
