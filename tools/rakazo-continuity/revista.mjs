import fs from 'node:fs/promises';
import {publicationIntent} from './expediente-publicacion.mjs';
import {acceptedDelivery,revisionRoot,operationalItem,rememberPublication} from './expediente.mjs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { artifact, summaryOf } from './pages.mjs';

const pageId = 'REPLACE_EDITORIAL_PAGE_ID';
const botId = 'REPLACE_EDITORIAL_BOT_ID';
const hash = source => createHash('sha256').update(source).digest('hex');
const layoutHash = '75af867e7573c2d1180be44ddc25e2fde2ddfe000f1b78ad41070f21f570fe14';

export function thematicHistory(studies) {
  const topics = [
    ['Mejorar el harness', /\b(?:harness(?:es)?|arn[eé]s|graph engineering|orquestaci[oó]n|orquestador|subagentes?|gates?|checkpoints?|loops?|grafos?|regresi[oó]n)|(?:arquitectura|coordinar|flujo|diseñar|larga duraci[oó]n).{0,45}agentes/i],
    ['Evaluación y calidad', /\b(?:eval(?:s|uaci[oó]n)?|benchmarks?|leaderboard|tests?|observabilidad|pruebas|m[eé]tricas)\b/i],
    ['Modelos e inferencia local', /\b(?:gguf|llama\.cpp|vulkan|cuda|inferencia|wsl|vram|inkling|qwen|modelos? locales?|ia local|hardware limitado|port[aá]tiles)\b/i],
    ['Herramientas y aprendizaje', /\b(?:claude|codex|fable|firecrawl|hermes|opencomputer|plugins?|skills?|certificaci[oó]n|mcp|editores)\b/i],
    ['Seguridad y procedencia', /\b(?:seguridad|procedencia|aviso del fbi|desmentido)\b/i],
  ];
  const groups = new Map([...topics.map(([name]) => [name, []]), ['Otras lecturas', []]]);
  for (const study of studies) {
    const topic = topics.find(([,pattern]) => pattern.test(study.titulo))?.[0] ?? 'Otras lecturas';
    groups.get(topic).push(study);
  }
  return [...groups].filter(([,fichas]) => fichas.length).map(([tema,fichas]) => ({tema,fichas}));
}

export function editorialBatch(cards, used, origin) {
  const result = [];
  for (const card of [...cards].sort((a, b) => String(b.id).localeCompare(String(a.id)))) {
    if (card.estado !== 'COMPLETA' || !/^\d{10,25}$/.test(card.id)) continue;
    if (!/\b(llama\.cpp|gguf|vulkan|cuda|safetensors|herdr|wsl|ram|llm|inferencia|memoria|contexto|hardware|modelos locales|tokens)\b/i.test(card.title)) continue;
    if (/exploit|evasión|ofensiv|pentest|red.team|ciberseguridad|jailbreak|malware|payload|inyección|uncensor/i.test(JSON.stringify(card))) continue;
    if (!Array.isArray(card.lines) || card.lines.length !== 5 || card.lines.some(x => typeof x !== 'string' || x.startsWith('Pendiente de normalizar'))) continue;
    const ficha = card.links?.find(x => x.title === 'Ficha completa e historial' && x.href?.startsWith(origin + '/app/artifacts/') && /^[a-z0-9]+$/.test(x.href.split('/').at(-1)))?.href;
    const fuente = card.links?.find(x => x.title === 'Fuente original' && /^https:\/\/(?:github\.com|raw\.githubusercontent\.com|arxiv\.org|huggingface\.co|docs\.nvidia\.com|learn\.microsoft\.com|pi\.dev)\//.test(x.href))?.href;
    if (!ficha || !fuente || used.has(ficha)) continue;
    used.add(ficha);
    result.push({ titulo: card.title.slice(0, 180), proyectos: card.proyectos, conclusiones: card.lines.slice(0, 4).map(x => x.slice(0, 420)), ficha, fuente });
    if (result.length === 6) break;
  }
  return result;
}

function editorialBlock(source) {
  const start = source.indexOf('const edicion =');
  const end = source.indexOf('const tinta =');
  return start >= 0 && end > start && ['dfcd0a29703283fc83e8fdc17a312b135e611134cb730212b578883b39c915f5', layoutHash, 'c2ee3bec094f1fdd16576c3baf15cc61584ad096614b2cadcd403261418f66f8', 'b19eaacbe2e0797146e7b7c8a75150792802b41ec214676e615d0d34f35d94cf', '1514262dda4af690d9e731449fc546fdf25fe056c642d1e7054b8c5d81aa5123', '3fbc7a648b54fd3379b6c487b879cf5fe768d8f74ec10e950793cf44d4154a6c', 'be06346b6e615a6b7f29129f38c5eba4cad51242836b48302257990fa9849dda', '888b50fb036c164c2700f2666903723f726fdf3876954ca01e06a2b548a2f21e', 'e255edf7beb505a1286f2167d1780472677ceefc5b32d1fe4b8dde675495c19e', 'e5dfeed6764de5c00da7e548e5e9ea503ee8628aef1e12ca1b35ec3d1f11c1da', 'ce91cdd612cdfdab4f81b940bc3d0ac38d7a383b265840b81562c6258e116d28', 'b5392bfd3c50921657ef89f8c175a3cdcb82f2f14c53f22474f437db6ccc8026', '37e4c8a4e1075cc5e4a598b380a3cbf5bd0be307895900a44ea73d5ada3e992d', '341cbb63878080ceb4afeaee6ea631fb19a32c517fcca2ca3025f2bbb1da9fc3', '2bdd286b6e0f7a09b57ca2f7a9d0e4abb74ac5bda02d7e4647ce58d3d7b9f36c', '6aedef9fe5ab7aee69aa66ee3b53b8e45b67c4f08a6b01b6777fcf58b5abce3a'].includes(hash(source.slice(end).trimEnd())) ? source.slice(start, end) : null;
}

async function editorialTarget(db, owner) {
  const bot = await db.bot.findFirstOrThrow({ where: { ...owner, id: botId, name: 'Elend Venture', archivedAt: null }, select: { computer: { select: { homeKey: true } } } });
  const homeKey = bot.computer?.homeKey;
  if (!homeKey || !/^[a-zA-Z0-9_-]+$/.test(homeKey)) throw Error('No verified editorial workspace');
  const home = path.join('/data/homes', homeKey);
  if (await fs.realpath(home) !== home) throw Error('Editorial workspace path mismatch');
  const page = await db.page.findFirstOrThrow({ where: { ...owner, id: pageId, botId, visibility: 'private', groupId: null }, select: { versions: { orderBy: { version: 'desc' }, select: { source: true, version: true } } } });
  const bloqueAnterior = editorialBlock(page.versions[0]?.source ?? '');
  if (!bloqueAnterior) throw Error('Editorial page layout changed; reconcile before refreshing feed');
  return { home, bloqueAnterior, versions: page.versions };
}

async function writeJson(target, data) {
  const temporary = target + '.' + randomUUID();
  try {
    await fs.writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, target);
  } finally { await fs.rm(temporary, { force: true }); }
}

export async function refreshEditorialFeed(db, owner, config, catalog) {
  const { home, bloqueAnterior, versions } = await editorialTarget(db, owner);
  const used = new Set(versions.flatMap(v => v.source.match(/https?:\/\/[^\s"'`,)}\]]+\/app\/artifacts\/[a-z0-9]+/g) ?? []));
  const fichas = editorialBatch([...(catalog.Dockson ?? []), ...(catalog.Sazed ?? [])], used, config.webOrigin);
  await writeJson(path.join(home, 'cuaderno-editorial.json'), { pageId, bloqueAnterior, fichas });
  return { candidates: fichas.length };
}

const seccion = 'Todos los guardados nuevos';
const postUrl = id => 'https://x.com/i/status/' + id;
const prefix = (rows, hasta) => hash(JSON.stringify(rows.slice(0, hasta).map(row => row.id)));

export function bookmarkRows(items) {
  return Object.entries(items).map(([id, item]) => {
    if (!/^\d{10,25}$/.test(id) || !['COMPLETA', 'PARCIAL', 'PENDIENTE', 'BLOQUEADA'].includes(item.estado)) throw Error('Invalid bookmark in editorial index: ' + id);
    const author = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([\w]{1,15})\/status\/(\d+)(?:[/?#]|$)/i.exec(item.url ?? '');
    const titulo = (author && author[2] === id ? '@' + author[1] + ' · ' : '') + id + ' · ' + item.estado;
    return { id, titulo, url: postUrl(id) };
  });
}

export function bookmarkEdition(rows, baseline, bloque, fecha, archivo) {
  const saved = /^  cobertura: (\{[^\n]+\}),$/m.exec(bloque);
  const prev = saved ? JSON.parse(saved[1]) : baseline;
  const { hasta, desde = hasta } = prev;
  if (!Number.isSafeInteger(desde) || desde < 0 || !Number.isSafeInteger(hasta) || hasta < desde || hasta > rows.length || prev.hash !== prefix(rows, hasta)) throw Error('Editorial bookmark checkpoint differs from archive');
  const previousPiece = bloque.split('\n').find(line => line.trimStart().startsWith('{"seccion":"' + seccion + '"'));
  if (saved) {
    const piece = previousPiece && JSON.parse(previousPiece.trim().replace(/,$/, ''));
    if (!piece || JSON.stringify(piece.enlaces.slice(0, -1).map(link => link.url)) !== JSON.stringify(rows.slice(desde, hasta).map(row => row.url)) || piece.enlaces.at(-1)?.url !== prev.archivo) throw Error('Saved edition is missing bookmark links');
  }
  const changed = !saved || fecha !== prev.fecha || hasta !== rows.length || prev.archivo !== archivo;
  const start = fecha === prev.fecha ? desde : hasta;
  const enlaces = rows.slice(start).map(({ titulo, url }) => ({ titulo, url }));
  enlaces.push({ titulo: 'Histórico completo · ' + rows.length + ' guardados', url: archivo });
  const cobertura = { fecha, desde: start, hasta: rows.length, hash: prefix(rows, rows.length), archivo };
  const pieza = { seccion, titulo: enlaces.length === 2 ? 'Un guardado nuevo' : enlaces.length - 1 + ' guardados nuevos', texto: 'Incluye también los pendientes, parciales y bloqueados.', enlaces };
  return { cambiado: changed, control: '  cobertura: ' + JSON.stringify(cobertura) + ',', pieza: '    ' + JSON.stringify(pieza) + ',' };
}

export function recoverBookmarkEdition(rows, baseline, versions, fecha, archivo) {
  let firstError;
  const blocks = versions.map(({ source }) => editorialBlock(source));
  if (!blocks[0]) throw Error('Editorial page layout changed; reconcile before refreshing feed');
  const hasCoverage = block => /^\s*["']?cobertura["']?\s*:/m.test(block ?? '');
  const everPublished = blocks.some(hasCoverage);
  for (const [i, block] of blocks.entries()) {
    if (!block || (!hasCoverage(block) && (i !== 0 || everPublished))) continue;
    try {
      if (hasCoverage(block) && !/^  cobertura: (\{[^\n]+\}),$/m.test(block)) throw Error('Invalid editorial checkpoint format');
      const data = bookmarkEdition(rows, baseline, block, fecha, archivo);
      return { ...data, cambiado: i > 0 || data.cambiado, restoredFrom: i > 0 ? versions[i].version : undefined };
    } catch (error) { firstError ??= error; }
  }
  throw firstError ?? Error('No valid editorial checkpoint in private version history');
}

export function retainedArticles(block, date) {
  const stamp = /^  fecha: ("\d{4}-\d{2}-\d{2}"),$/m.exec(block);
  if (!stamp || JSON.parse(stamp[1]) !== date) return [];
  return block.split('\n').filter(line => line.startsWith('    {"seccion":"Análisis · ')).map(line => {
    const { seccion, ...article } = JSON.parse(line.trimEnd().replace(/,$/, ''));
    return { ...article, id: seccion.slice('Análisis · '.length) };
  });
}

export function preparedCoverage(data, articles = retainedArticles(data.bloqueAnterior, data.fecha)) {
  if (new Set(articles.map(a => a.id)).size !== articles.length || articles.some(a => !/^\d{10,25}$/.test(a.id) || !a.titulo?.trim() || !a.texto?.trim() || !a.enlaces?.length || a.enlaces.some(l => !l.titulo?.trim() || !/^https:\/\//.test(l.url)))) throw Error('Invalid editorial articles');
  const piece = JSON.parse(data.pieza.trim().slice(0, -1));
  const n = piece.enlaces.length - 1;
  const portada = { tema: 'Tus guardados de X', titulo: n === 1 ? 'Un nuevo guardado en tu cuaderno' : n ? `${n} nuevos guardados en tu cuaderno` : 'Tu cuaderno, al día', entradilla: 'La edición reúne lo que Rakazo ha archivado. Cada entrada muestra el estado de su ficha, también si aún está pendiente.', porQue: 'Abre la entrada que te interese o consulta el índice privado para volver a cualquier guardado anterior.', enlaces: [] };
  if (articles.length) {
    portada.tema = 'Análisis documental';
    portada.titulo = `${articles.length} ${articles.length === 1 ? 'ficha analizada' : 'fichas analizadas'}`;
    portada.entradilla = 'Las piezas explican qué se comprobó, qué te aporta y qué límites tiene la evidencia. El índice va al final y no sustituye el análisis.';
    portada.porQue = 'Puedes consultar las fuentes de cada pieza para distinguir el resultado de las promesas.';
  }
  const text = s => typeof s === 'string' && s.trim().length > 0;
  const analysis = articles.map(({id,titulo,texto,enlaces,lectura}) => {
    if (lectura !== undefined && !(Array.isArray(lectura) && lectura.length === 3 && lectura.every(a => a && [a.etiqueta,a.titulo,a.texto,a.rotulo].every(text) && Array.isArray(a.puntos) && a.puntos.length && a.puntos.every(p => p && text(p.texto) && (p.titulo === undefined || text(p.titulo)) && (p.original === undefined || text(p.original)))))) throw Error('Invalid editorial reading');
    return '    ' + JSON.stringify({seccion:'Análisis · '+id,titulo,texto,enlaces,lectura}) + ',\n';
  }).join('');
  const replacement = `const edicion = {\n  fecha: ${JSON.stringify(data.fecha)},\n  etiqueta: ${JSON.stringify('Edición · ' + data.fecha)},\n  portada: ${JSON.stringify(portada)},\n${data.control}\n${data.historico ? '  historico: ' + JSON.stringify(data.historico) + ',\n' : ''}  piezas: [\n${analysis}${data.pieza}\n  ],\n};\n\n`;
  return { pageId, edits: [{ find: data.bloqueAnterior, replace: replacement }] };
}

// Accept the same five fields as headings in a civil study, not a table of contents or a quoted example.
export function headingSummary(section, who) {
  if (!['Dockson','Sazed'].includes(who) || /^\s*(?:```|~~~)/m.test(section)) return null;
  const parts = section.replaceAll('\r\n','\n').split(/^## ([^\n]+)$/m);
  const labels = ['Conclusión','Para ti','Recomendación','Límite','Fuentes'];
  const at = parts.findLastIndex((s,i) => i % 2 === 1 && s.trim() === labels[0]);
  if (at < 0) return null;
  const lines = [];
  for (const [i,label] of labels.entries()) {
    const pos = at + 2*i, body = parts[pos+1]?.trim();
    if (parts[pos]?.trim() !== label || !body || (label === 'Fuentes' && !/https:\/\/\S+/.test(body))) return null;
    lines.push(label + ': ' + body);
  }
  return lines;
}

// A short reading of an approved study, independent of the five-section editorial article.
export function studyBrief(section, reason) {
  const match = [...section.matchAll(/^(?:#{1,4}[ \t]+Conclusión[ \t]*:?|Conclusión:)[ \t]*(.*)$/gmi)].at(-1);
  const paragraph = match && (match[1].trim() || section.slice(match.index + match[0].length).trimStart().split(/\n\s*\n|\n(?=#)/)[0]);
  const text = (paragraph && !paragraph.startsWith('#') ? paragraph : reason ?? '').replace(/\s+/g,' ').trim();
  if (text.length <= 640) return text;
  const cut = text.slice(0, 640), sentence = cut.match(/^(.{50,}[.!?])\s/u);
  return sentence?.[1] ?? cut.replace(/\s+\S*$/, '') + '…';
}

export async function refreshEditorialCoverage(db, owner, config, returnFeed = false) {
  const { home, bloqueAnterior, versions } = await editorialTarget(db, owner);
  const items = JSON.parse(await fs.readFile(path.join(config.knowledge, 'indice.json'), 'utf8')).items;
  const rows = bookmarkRows(items);
  const folder = path.join(config.knowledge,'lotes/resultados-supervisor');
  const latest = new Map();
  for (const file of await fs.readdir(folder)) {
    const id = /^(\d{10,25})-[\w-]+\.json$/.exec(file)?.[1];
    if (!id || !items[id]) continue;
    const name = path.join(folder,file), time = (await fs.stat(name)).mtimeMs;
    if (!(latest.get(id)?.time >= time)) latest.set(id,{name,time});
  }
  const published = new Set(versions.flatMap(v=>[...v.source.matchAll(/"seccion":"Análisis · (\d+)"/g)].map(m=>m[1])));
  const gone=await (await import("./ficha-borrada.mjs")).absentFromNotebook(path.dirname(config.configPath));
  const additions = [], studies = [], briefs = new Map();let pilotRevision;
  for (const row of [...rows].sort((a,b)=>(latest.get(b.id)?.time??0)-(latest.get(a.id)?.time??0))) {
    if(gone.has(row.id))continue; // Keep the admission row for the X frontier and editorial checkpoint only.
    const item=await operationalItem(config,row.id,items[row.id]), managed=item.versionExpediente!==undefined;
    const accepted=managed?await acceptedDelivery(revisionRoot(config,row.id),row.id,item,config.team):null;
    const last=latest.get(row.id); if (managed?!accepted:!last) continue;
    const r = managed ? accepted.reading : JSON.parse(await fs.readFile(last.name,'utf8')), route = r.equipo?.routing;
    if (r.id !== row.id || !route) continue;
    if (route.titulo) row.titulo = route.titulo+' · '+items[row.id].estado;
    if (items[row.id].estado!=='COMPLETA' || r.estado!=='COMPLETA' || r.pendiente?.length!==0 || r.equipo?.supervision?.action!=='approve') continue;
    const who=route.specialist, actor=config.team[who];
    if (!['Dockson','Marsh','Sazed'].includes(who) || !r.equipo.receipts?.some(x=>x.botId===actor.id && x.completed && ['correct','investigate'].includes(x.phase)) || !r.equipo.receipts.some(x=>x.botId===config.team.Tindwyl.id && x.completed && x.phase==='supervise')) continue;
    if (items[row.id].ficha!==`fichas/${row.id}.md`) continue;
    const text=accepted?.ficha??await fs.readFile(path.join(config.knowledge,items[row.id].ficha),'utf8');
    const section=text.slice(text.lastIndexOf('\n# ')+1).trim();
    briefs.set(row.id,{resumen:studyBrief(section,r.motivo),botId:actor.id,name:'guardado-'+row.id+'-ficha.md',hash:hash(text)});
    let lines=summaryOf(text);
    if (lines.some(s=>s.startsWith('Pendiente de normalizar'))) lines=headingSummary(section,who) ?? lines;
    const titulo=route.titulo || /^# (.{5,180})$/m.exec(section)?.[1]?.replace(/\s*[—–-]\s*COMPLETA\s*$/,'');
    if (!titulo || /^Guardado \d+$/.test(titulo) || lines.some(x=>x.startsWith('Pendiente de normalizar')) || /exploit|evasión|ofensiv|pentest|red.team|jailbreak|malware|payload|investigar vulnerabilidades/i.test([titulo,...lines].join(' '))) continue;
    const full=await artifact(db,owner,botId,'estudio-'+row.id+'.md','text/markdown',Buffer.from(section));
    const urls=[...new Set(lines[4].match(/https:\/\/[^\s<>]+/g)??[])].map(u=>u.replace(/[;·.,)]+$/,'')).filter(u=>!/^https:\/\/(?:www\.)?(?:x|twitter)\.com\//.test(u));
    const ficha = config.webOrigin+'/app/artifacts/'+full.id;
    const conclusion = lines[0].replace(/^Conclusión:\s*/, '');
    studies.push({id:row.id,titulo,resumen:conclusion.split(/\n\n|(?<=\.)\s/)[0].slice(0,280),ficha});
    if(managed&&config.pilotoEncargo?.id===row.id)pilotRevision={ref:item.ultimaAceptada,artifactId:full.id};
    if (managed ? item.ultimaAceptada.runEntrega!==item.ultimaPublicada?.runEntrega : !published.has(row.id)) additions.push({id:row.id,titulo,texto:who+' · '+conclusion+'\n\n'+lines.slice(1,4).join('\n\n'),enlaces:[{titulo:'Leer el estudio completo de '+who,url:ficha},{titulo:'Guardado original',url:row.url},...urls.slice(0,3).map(url=>({titulo:'Fuente · '+new URL(url).hostname,url}))]});
  }
  for(const row of rows)if(['PENDIENTE','PARCIAL'].includes(items[row.id].estado)&&row.titulo.includes(row.id)){
    const item=items[row.id];if(item.post!=='posts/'+row.id+'.json')continue;
    const post=JSON.parse(await fs.readFile(path.join(config.knowledge,item.post),'utf8'));
    const title=post.article?.title??post.article_title?.title??post.note_tweet?.text??post.text;
    if(typeof title==='string'&&title.trim())row.titulo=title.trim().split('\n')[0].slice(0,100)+' · '+item.estado;
  }
  const baselinePath = path.join(path.dirname(config.configPath), 'editorial-baseline.json');
  const baseline = { hasta: rows.length, hash: prefix(rows, rows.length) };
  try { await fs.writeFile(baselinePath, JSON.stringify(baseline) + '\n', { mode: 0o600, flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const history = '# Histórico de guardados de X\n\n' + rows.length + ' guardados archivados.\n\n' + [...rows].reverse().map(row => '- [' + row.titulo + '](' + row.url + ')').join('\n') + '\n';
  const result = await artifact(db, owner, botId, 'historico-guardados-x.md', 'text/markdown', Buffer.from(history));
  if (!/^[a-z0-9]+$/.test(result.id)) throw Error('Invalid private archive ID');
  const fecha = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  const { restoredFrom, ...data } = recoverBookmarkEdition(rows, JSON.parse(await fs.readFile(baselinePath, 'utf8')), versions, fecha, config.webOrigin + '/app/artifacts/' + result.id);
  const piece=JSON.parse(data.pieza.trim().slice(0,-1)), indexed=new Set(studies.map(s=>s.id));
  const {cohort}=await import('./vault-corte.mjs');
  const dailyLinks=new Map(piece.enlaces.slice(0,-1).map(l=>[l.url.split('/').at(-1),l]));
  const extra=[...briefs.keys()].filter(id=>!indexed.has(id));
  const newIds=extra.length&&owner.spaceId==='REPLACE_EDITORIAL_SPACE_ID'?new Set((await cohort(path.dirname(config.configPath),owner,pageId,extra,'6af442e8de2b69160ff1de9237b94cc2bb091fe9a7b61cae33b5b1bbe0d2e653')).newIds):new Set();
  for(const id of extra){
    const link=dailyLinks.get(id),brief=briefs.get(id);if(!brief?.resumen||(!link&&!newIds.has(id)))continue;
    if(link)link.resumen=brief.resumen;
    const {botId,name,hash}=brief,file=await db.artifact.findFirst({where:{...owner,botId,groupId:null,name,hash,mimeType:'text/markdown'},select:{id:true}});
    if(!file)continue;
    const ficha=config.webOrigin+'/app/artifacts/'+file.id;if(link)link.ficha=ficha;
    if(newIds.has(id))studies.push({id,titulo:rows.find(r=>r.id===id).titulo.replace(/ · COMPLETA$/,''),resumen:brief.resumen,ficha});
  }
  data.pieza='    '+JSON.stringify(piece)+',';
  const historico = thematicHistory(studies);
  const feed = { pageId, bloqueAnterior, fecha, historico, ...data };
  const articles=[...new Map([...retainedArticles(bloqueAnterior,fecha).filter(a=>!gone.has(a.id)),...additions].map(a=>[a.id,a])).values()];
  const publicacion=preparedCoverage(feed,articles);
  const cambiado=data.cambiado || additions.length>0 || !bloqueAnterior.includes(data.pieza) || !bloqueAnterior.includes('\n  historico: '+JSON.stringify(historico)+',\n');
  // Bind the native Elend run to the exact proposed page bytes, not to a later archive scan.
  if(config.editorialRun && pilotRevision && cambiado){
    const base=versions[0],edit=publicacion.edits[0];
    if(!base.source.startsWith(edit.find))throw Error('Base editorial del piloto no verificable');
    if(edit.find!==edit.replace){
      const intent=publicationIntent({id:pageId,visibility:'private',version:base.version,source:base.source},edit.replace+base.source.slice(edit.find.length),pilotRevision.ref,pilotRevision.artifactId,config.editorialRun);
      await rememberPublication(path.dirname(config.configPath),intent);
    }
  }
  const prepared = { ...feed, cambiado, publicacion };
  await writeJson(path.join(home, 'cuaderno-guardados.json'), prepared);
  return returnFeed ? prepared : { bookmarks: rows.length, changed: cambiado, articles:articles.length, restoredFrom };
}
