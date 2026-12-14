import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { researchTeam, copyResearchTree, teamReview, preserveFicha, readContinuationReceipt } from './team.mjs';
import { resumeNonce } from './routine.mjs';
import { reserveAssignment, sealDelivery, recordReview, acceptedDelivery } from './expediente.mjs';
import { connectArticleMedia, lookupArticleMediaOnce } from './x-media-lookup.mjs';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const digest = text => createHash('sha256').update(text).digest('hex');
export async function recoveredMedia(packet, id) {
  const prefix = 'fuentes/' + id + '/';
  const folder = path.join(packet, prefix);
  const manifest = await fs.readFile(path.join(folder, 'manifest.json'), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '{}';
    throw error;
  });
  const recovery = JSON.parse(manifest).x_media_recovery;
  if (!recovery) return null;
  const verified = async (ruta, sha256) => {
    if (typeof ruta !== 'string' || !ruta.startsWith(prefix) || !/^[\w.-]+$/.test(ruta.slice(prefix.length)) || ['.', '..'].includes(ruta.slice(prefix.length))) throw Error('Invalid recovered evidence path');
    const file = path.join(packet, ruta);
    if (await fs.realpath(file) !== file || !(await fs.lstat(file)).isFile() || digest(await fs.readFile(file)) !== sha256) throw Error('Recovered evidence mismatch');
    return file;
  };
  const receipt = JSON.parse(await fs.readFile(await verified(recovery.receipt, recovery.sha256), 'utf8'));
  if (receipt.post !== id || !Array.isArray(receipt.files) || !Array.isArray(receipt.missing)) throw Error('Invalid recovered evidence receipt');
  const files = [];
  for (const { ruta, sha256, type } of receipt.files) {
    if (!['photo', 'video', 'video_preview'].includes(type)) throw Error('Invalid recovered evidence type');
    await verified(ruta, sha256);
    files.push({ ruta, type });
  }
  return files.length ? { receipt: recovery.receipt, files } : null;
}

export async function copyRecoveredMedia(source, target, id, media) {
  const folder = path.join(target, 'fuentes', id);
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  if (await fs.realpath(folder) !== folder) throw Error('Unsafe media packet folder');
  for (const ruta of [media.receipt, ...media.files.map(x => x.ruta)]) {
    const bytes = await fs.readFile(path.join(source, ruta)), destination = path.join(target, ruta);
    try { await fs.writeFile(destination, bytes, { flag: 'wx', mode: 0o600 }); }
    catch (e) { if (e.code !== 'EEXIST' || await fs.realpath(destination) !== destination || digest(await fs.readFile(destination)) !== digest(bytes)) throw e; }
  }
}

export async function waitForHumanInput(run, { read, stopped, pause, notify }) {
  if (run?.status !== 'waiting_input') return run;
  await notify();
  while (run?.status === 'waiting_input') {
    if (stopped()) throw Error('interrupted');
    await pause();
    if (stopped()) throw Error('interrupted');
    run = await read();
  }
  return run;
}

// A parked assignment either owns a live run or is waiting for its next actor to be free.
export function runnableBookmarks(pending, parked, busyBots, liveRuns, coordinator) {
  return pending.filter(({id}) => {
    const wait = parked[id]?.waiting;
    if (!wait) return !busyBots.has(coordinator);
    return wait.runId ? !liveRuns.has(wait.runId) || (wait.checkAt !== undefined && Date.now() >= wait.checkAt) : !busyBots.has(wait.botId);
  }).sort((a,b) => Number(!!parked[b.id]) - Number(!!parked[a.id]));
}

// An incident recovery may drain only pre-existing, individually reviewed documentary packets.
export function inRecoveryScope(scope, assignment) {
  return !scope || !!(assignment?.assignment && scope.assignments[assignment.id] === assignment.assignment && ['Dockson','Sazed'].includes(assignment.team?.route?.specialist));
}
// An archived delivery can start hours after the dossier was reserved.
export async function readDeliveryFicha(base, result) {
  const ficha = await fs.readFile(path.join(base, 'ficha.md'), 'utf8');
  if (result?.dictamen_separado !== true) return ficha;
  const appendix = path.join(base, 'dictamen.md');
  const stat = await fs.lstat(appendix);
  if (!stat.isFile() || stat.size > 16000) throw Error('Invalid separate documentary verdict');
  const text = (await fs.readFile(appendix, 'utf8')).trim();
  if (!/^Estado actual: (?:COMPLETA|PARCIAL|BLOQUEADA|PENDIENTE)[^\S\n]*(?:\n|$)/.test(text)) throw Error('Invalid separate documentary verdict');
  return ficha + '\n\n' + text + '\n';
}
export function watchBaseline(archiveOnly, createdAt, reservedAt) {
  return archiveOnly ? createdAt.getTime() : reservedAt;
}
export function continuousState(previous = {}) {
  const { day, deadline, roundLimit, ...state } = previous;
  const result = { used: 0, stalls: {}, deferred: [], active: null, ...state, version: 1 };
  if (!Number.isSafeInteger(result.used) || result.used < 0 || !Array.isArray(result.deferred) || !result.stalls || typeof result.stalls !== 'object') throw Error('Invalid continuous checkpoint');
  return result;
}

export function reconsiderDeferred(ledger, inputs) {
  ledger.deferredInputs ??= {};
  for (const id of ledger.deferred) {
    if (ledger.incidents?.[id]) continue; // Keep the exact native receipt for recovery; new input is not a retry authorization.
    if (ledger.deferredInputs[id] && ledger.deferredInputs[id] !== inputs[id]) {
      ledger.deferred = ledger.deferred.filter(x => x !== id);
      delete ledger.stalls[id];
      delete ledger.coverage?.[id];
      delete ledger.deferredInputs[id];
    } else ledger.deferredInputs[id] = inputs[id];
  }
}
const articleLink = url => /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/i\/article\/(\d{10,25})(?:[/?#]|$)/i.exec(url ?? '')?.[1];
const statusLink = url => /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^?#]+\/status\/(\d{10,25})(?:[/?#]|$)/i.exec(url)?.[1];

export function relatedXPosts(post, includes = post.includes ?? {}) {
  const byId = new Map([...(includes.posts ?? []), ...(includes.tweets ?? [])].map(p => [p.id, p]));
  const linked = new Map([[post.id, post]]), missing = new Set();
  for (const p of linked.values()) for (const ref of p.referenced_tweets ?? p.referenced_posts ?? []) {
    if (!['quoted', 'retweeted'].includes(ref.type) || !/^\d{10,25}$/.test(ref.id) || linked.has(ref.id)) continue;
    if (byId.has(ref.id)) linked.set(ref.id, byId.get(ref.id));
    else missing.add(ref.id);
  }
  return { posts: [...linked.values()], missing: [...missing] };
}

export function bookmarkPostMedia(post, includes = post.includes ?? {}) {
  const keys = new Set(relatedXPosts(post, includes).posts.flatMap(p => p.attachments?.media_keys ?? []));
  return (includes.media ?? []).filter(m => keys.has(m.media_key));
}

export function bookmarkContextParts(post) {
  const context = relatedXPosts(post);
  return articleTextParts(JSON.stringify({ posts: context.posts.map(p => ({ id: p.id, author_id: p.author_id, text: p.note_tweet?.text ?? p.text, attachments: p.attachments, entities: p.entities, references: p.referenced_tweets ?? p.referenced_posts })), missing: context.missing }, null, 2));
}

export function bookmarkArticles(post, includes = post.includes ?? {}) {
  const articles = new Map();
  for (const p of relatedXPosts(post, includes).posts) {
    if (!/^\d{10,25}$/.test(p.id)) continue;
    const own = articleLink(p.article_title?.url);
    const links = new Set([own, ...(p.entities?.urls ?? []).flatMap(x => [articleLink(x.expanded_url), articleLink(x.unwound_url)])].filter(Boolean));
    if (!links.size && (p.article_title || p.article)) links.add(null);
    for (const id of links) {
      const key = id ?? p.id, body = p.article?.plain_text;
      // A post can link another Article; its own plain_text doesn't cover that Article.
      const text = (links.size === 1 || id === own) && typeof body === 'string' && body.trim() ? body : null;
      if (!articles.has(key) || text) articles.set(key, { key, id, postId: p.id, text });
    }
  }
  return [...articles.values()];
}

export function articleTextParts(text) {
  const chars = [...text], parts = [];
  for (let i = 0; i < chars.length; i += 2800) parts.push(chars.slice(i, i + 2800).join(''));
  return parts;
}

export function articleComponents(article, post, includes = post.includes ?? {}) {
  const source = relatedXPosts(post, includes).posts.find(p => p.id === article.postId)?.article;
  if (!article.text || source?.plain_text !== article.text) return null;
  return { entities: source.entities ?? {}, media: articleMedia(source,includes) };
}

function articleMedia(source,includes) {
  const mediaKeys = [...new Set([source.cover_media, ...(source.media_entities ?? [])]
    .map(x => typeof x === 'string' ? x : x?.media_key).filter(x => typeof x === 'string' && x))];
  const includesMedia = new Map((includes.media ?? []).map(x => [x.media_key, x]));
  return mediaKeys.map(key => includesMedia.get(key) ?? { media_key: key });
}

export function citedMediaGaps(post, includes, archived) {
  const gaps=new Map();
  for(const quoted of relatedXPosts(post,includes).posts.slice(1)){
    if(!quoted.article)continue;
    for(const entry of articleMedia(quoted.article,includes)){
      const key=entry.media_key;
      if(!/^\d{1,3}_\d{10,25}$/.test(key)||entry.url||entry.preview_image_url||entry.variants?.some(v=>v.url)||archived.some(f=>f.type!=='video_preview'&&path.basename(f.ruta).startsWith(`x-media-${key}-`)))continue;
      if(!gaps.has(quoted.id))gaps.set(quoted.id,new Set());
      gaps.get(quoted.id).add(key);
    }
  }
  return gaps;
}

export async function archiveXArticle(knowledge, post, includes, article, provenance) {
  if (!article.text) return;
  if (![post.id, article.key, article.postId].every(id => /^\d{10,25}$/.test(id))) throw Error('Invalid article archive identity');
  const dir = 'fuentes/' + post.id;
  await fs.mkdir(path.join(knowledge, dir), { recursive: true, mode: 0o700 });
  if (await fs.realpath(path.join(knowledge, dir)) !== path.join(knowledge, dir)) throw Error('Article archive escaped its objective');
  const preserve = async (ruta, content) => {
    const file = path.join(knowledge, ruta), sha256 = digest(content);
    try { await fs.writeFile(file, content, { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (await fs.realpath(file) !== file || digest(await fs.readFile(file)) !== sha256) throw Error('Conflicting article archive: ' + ruta);
    return { ruta, sha256, bytes: Buffer.byteLength(content) };
  };
  const sha256 = digest(article.text), prefix = dir + '/articulo-' + article.key + '-api-x-' + sha256, parts = [];
  for (const text of articleTextParts(article.text)) parts.push(await preserve(prefix + '-parte-' + String(parts.length + 1).padStart(2, '0') + '.txt', text));
  const data = JSON.stringify(articleComponents(article, post, includes));
  const components = [];
  for (const text of articleTextParts(data)) components.push(await preserve(prefix + '-componentes-' + digest(data) + '-parte-' + String(components.length + 1).padStart(2, '0') + '.txt', text));
  const url = article.id ? 'https://x.com/i/article/' + article.id : 'https://x.com/i/status/' + article.postId;
  const receipt = { provider: 'X API via Composio', url, postId: article.postId, provenance, sha256, parts, components };
  return preserve(prefix + '-' + digest(JSON.stringify(receipt)) + '-lectura.json', JSON.stringify(receipt, null, 2) + '\n');
}

function xMediaUrl(entry) {
  const video = ['video','animated_gif'].includes(entry.type);
  const options = video ? (entry.variants ?? []).filter(v => v.content_type === 'video/mp4').sort((a,b) => (a.bit_rate ?? 0)-(b.bit_rate ?? 0)).map(v=>v.url) : entry.type === 'photo' ? [entry.url] : [];
  for (const raw of options) {
    let url;
    try { url = new URL(raw); } catch { continue; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) continue;
    if (video ? url.hostname === 'video.twimg.com' && url.pathname.endsWith('.mp4') : url.hostname === 'pbs.twimg.com' && /^\/media\/[\w.-]+$/.test(url.pathname)) return { url: url.href, type: video ? 'video' : 'photo' };
  }
  return null;
}

export async function fetchXMedia(entry, fetcher = fetch) {
  const source = xMediaUrl(entry);
  if (!source) return null;
  const limit = 10*1024*1024;
  const response = await fetcher(source.url, {redirect:'error', credentials:'omit', signal:AbortSignal.timeout(15000)});
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) throw Error('X media unavailable within size limit');
  const chunks = []; let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const {value,done}=await reader.read(); if(done)break;
      size+=value.byteLength;
      if(size>limit)throw Error('X media exceeds size limit');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(()=>{}); }
  const data=Buffer.concat(chunks);
  const ext=source.type==='video' ? (data.toString('ascii',4,8)==='ftyp'?'mp4':null) : data.subarray(0,3).equals(Buffer.from([255,216,255]))?'jpg':data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP'?'webp':/^GIF8[79]a/.test(data.toString('ascii',0,6))?'gif':null;
  if(!ext)throw Error('Unexpected X media format');
  return {...source,data,ext};
}

export async function archiveXMedia(base, id, entries, writeJson, fetcher = fetch) {
  if (!/^\d{10,25}$/.test(id)) throw Error('Invalid X media objective');
  const prefix = 'fuentes/' + id + '/', dir = path.join(base,prefix);
  const candidates = [...new Map(entries.filter(e=>/^\d{1,3}_\d{10,25}$/.test(e.media_key)).map(e=>[e.media_key,e])).values()];
  if (!candidates.length) return;
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  if (await fs.realpath(dir) !== path.resolve(dir)) throw Error('X media archive escaped its objective');
  const manifestFile = dir+'manifest.json';
  const original = await fs.readFile(manifestFile,'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  const manifest = JSON.parse(original ?? '{}');
  if (manifest.x_media_recovery) {
    await recoveredMedia(base,id);
  }
  const previous = manifest.x_media_recovery ? JSON.parse(await fs.readFile(path.join(base,manifest.x_media_recovery.receipt),'utf8')) : {files:[],missing:[]};
  const files = [...previous.files], missing = previous.missing.filter(x => !candidates.some(e=>e.media_key===x?.media_key));
  for (const e of candidates) {
    if (files.some(f => f.type!=='video_preview' && (f.media_key===e.media_key || f.ruta?.split('/').at(-1).includes(e.media_key+'.')))) continue;
    let media;
    try { media=await fetchXMedia(e,fetcher); }
    catch(error) { missing.push({media_key:e.media_key,reason:error?.name==='TimeoutError'?'CDN timeout':'CDN unavailable or rejected'});continue; }
    if (!media) { missing.push({media_key:e.media_key,reason:'No usable X API media URL'}); continue; }
    const sha256=digest(media.data), ruta=prefix+'x-media-'+e.media_key+'-'+sha256+'.'+media.ext, file=path.join(base,ruta);
    try { await fs.writeFile(file,media.data,{flag:'wx',mode:0o600}); } catch(error) { if(error.code!=='EEXIST')throw error; }
    if (await fs.realpath(file)!==file || digest(await fs.readFile(file))!==sha256) throw Error('Conflicting X media bytes');
    files.push({ruta,sha256,type:media.type,url:media.url,media_key:e.media_key});
  }
  const value=JSON.stringify({post:id,files,missing},null,2)+'\n', sha256=digest(value), receipt=prefix+'x-media-'+sha256+'.json';
  if(manifest.x_media_recovery?.sha256===sha256)return;
  try { await fs.writeFile(path.join(base,receipt),value,{flag:'wx',mode:0o600}); } catch(error) { if(error.code!=='EEXIST')throw error; }
  const actual=await fs.readFile(manifestFile,'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(actual!==original)throw Error('X media manifest changed during recovery');
  await writeJson(manifestFile,{...manifest,x_media_recovery:{receipt,sha256}});
}

export async function verifyArticleArchive(base, id, ruta, { withMedia = false } = {}) {
  const prefix = 'fuentes/' + id + '/';
  const read = async (name, sha256, bytes) => {
    if (typeof name !== 'string' || !name.startsWith(prefix) || !/^articulo-\d+-api-x-[\w-]+\.(txt|json)$/.test(name.slice(prefix.length))) throw Error('Invalid article evidence path');
    const file = path.join(base, name);
    if (await fs.realpath(file) !== file || !(await fs.lstat(file)).isFile()) throw Error('Invalid article evidence path');
    const raw = await fs.readFile(file);
    if (sha256 !== undefined && (digest(raw) !== sha256 || raw.length !== bytes)) throw Error('Article evidence part mismatch');
    return raw;
  };
  const receipt = JSON.parse(await read(ruta));
  if (receipt.provider !== 'X API via Composio' || !(articleLink(receipt.url) || statusLink(receipt.url)) || !receipt.provenance || !receipt.parts?.length || !receipt.components?.length) throw Error('Invalid native X article receipt');
  const parts = async entries => Buffer.concat(await Promise.all(entries.map(x => read(x.ruta, x.sha256, x.bytes))));
  const body = await parts(receipt.parts);
  if (digest(body) !== receipt.sha256 || !body.toString().trim()) throw Error('Article evidence body mismatch');
  const content = JSON.parse(await parts(receipt.components));
  if (!content?.entities || !Array.isArray(content.media)) throw Error('Article evidence components mismatch');
  return withMedia ? { ...receipt, media: content.media } : receipt;
}

export function verifyNativeMediaClaim(archives, reading) {
  // X may return a media key without the expanded record, even when explicitly requested.
  if (reading.estado === 'COMPLETA' && reading.imagenes.estado === 'no_aplica' && archives.some(receipt => receipt.media.length)) throw Error('Native article media not evaluated');
}

export function verifyNativeArticleReading(post, archives, reading) {
  if (reading.estado !== 'COMPLETA') return;
  verifyNativeMediaClaim(archives.map(([, receipt]) => receipt), reading);
  const urls = new Set([
    ...bookmarkArticles(post).map(a => a.id ? 'https://x.com/i/article/' + a.id : 'https://x.com/i/status/' + a.postId),
    ...archives.map(([, receipt]) => receipt.url),
  ]);
  for (const url of urls) {
    if (!reading.fuentes.some(f => f.url === url && f.cobertura === 'completa' && archives.some(([ruta, receipt]) => ruta === f.recibo_articulo && receipt.url === url))) throw Error('Missing verified native X article receipt');
  }
}

export function deliveryFeedback(error) {
  if (error.message === 'Native article media not evaluated') return 'El recibo del artículo enumera medios: examina los archivos ya archivados, registra qué aporta cada medio esencial y deja PARCIAL si falta alguno indispensable. No repitas la lectura del cuerpo acreditado.';
  if (error.message === 'Missing verified native X article receipt') return 'En resultado.json, cada artículo nativo completo debe enlazar el recibo de archivo exacto en fuentes[].recibo_articulo; usa el URL exacto del artículo y documenta los bloques y medios examinados.';
  if (error.message === 'Missing complete native X article coverage') return 'No basta el post o la vista previa: comprueba el artículo nativo, registra su URL y evidencia de lectura completa o deja la ficha PARCIAL.';
  if (['Original content or essential images remain incomplete','Incomplete reading cannot close an objective'].includes(error.message)) return error.message + ': si falta evidencia esencial, entrega PARCIAL con la pregunta pendiente; no declares completa una fuente que no has podido revisar.';
  if (error.code === 'ENOENT' && ['resultado.json','ficha.md'].includes(path.basename(error.path ?? ''))) return 'Falta ' + path.basename(error.path) + ' en el workspace de esta asignación. Guarda el archivo usando el trabajo existente.';
  return /^(Formato no admitido|SHA-256 hash incorrecto) en imagenes\.archivos: /.test(error.message) ? error.message : 'No se pudo validar ficha.md, resultado.json o sus evidencias. Comprueba que existen, coinciden con el encargo y cumplen el contrato de entrega.';
}
export function readingResult(value, id, assignment, text, authorId, post) {
  if (value?.id !== id || value.assignment !== assignment || !['COMPLETA', 'PARCIAL', 'BLOQUEADA'].includes(value.estado)) throw Error('Invalid reading result identity/state');
  if (typeof value.motivo !== 'string' || value.motivo.length < 40 || !Array.isArray(value.pendiente) || !Array.isArray(value.fuentes) || !value.fuentes.length) throw Error('Reading result lacks evidence');
  for (const source of value.fuentes) {
    if (typeof source.url !== 'string' || !/^https?:\/\//.test(source.url) || !['completa', 'parcial', 'inaccesible'].includes(source.cobertura) || typeof source.evidencia !== 'string' || source.evidencia.length < 20) throw Error('Invalid source evidence');
  }
  const stated = [...text.replaceAll('*', '').matchAll(/^Estado actual:\s*(COMPLETA|PARCIAL|BLOQUEADA|PENDIENTE)\b/gim)].at(-1)?.[1].toUpperCase();
  if (stated !== value.estado) throw Error('Reading result disagrees with the saved ficha');
  if (value.estado === 'COMPLETA' && (value.pendiente.length || !value.fuentes.some(x => x.cobertura === 'completa'))) throw Error('Incomplete reading cannot close an objective');
  if (value.estado === 'PARCIAL' && (!value.pendiente.length || value.pendiente.some(x => typeof x !== 'string' || !x.trim()))) throw Error('Partial reading needs an outstanding documentary action');
  const original = value.original, images = value.imagenes;
  if (!original || !['post', 'articulo', 'hilo'].includes(original.tipo) || !/^https?:\/\//.test(original.url ?? '') || !['completa', 'parcial', 'inaccesible'].includes(original.cobertura)) throw Error('Missing original article/thread coverage');
  if (!images || !['no_aplica', 'archivadas', 'faltan'].includes(images.estado) || !Array.isArray(images.archivos)) throw Error('Missing image archive coverage');
  if (images.estado === 'archivadas' && !images.archivos.length) throw Error('Image URLs are not an archive');
  if (value.estado === 'COMPLETA' && (original.cobertura !== 'completa' || images.estado === 'faltan')) throw Error('Original content or essential images remain incomplete');
  if (value.estado === 'COMPLETA' && post && bookmarkArticles(post).some(a => !value.fuentes.some(f => f.cobertura === 'completa' && (a.id ? articleLink(f.url) === a.id : original.tipo === 'articulo' && statusLink(f.url) === a.postId)))) throw Error('Missing complete native X article coverage');
  if (original.tipo === 'hilo' && (!authorId || original.autor_id !== authorId)) throw Error('Thread author differs from the bookmarked author');
  return value;
}

export async function verifyImageArchive(knowledge, id, images) {
  const base = await fs.realpath(knowledge), prefix = 'fuentes/' + id + '/';
  const seen = new Set();
  for (const entry of images.archivos) {
    if (typeof entry.ruta !== 'string' || !entry.ruta.startsWith(prefix) || seen.has(entry.ruta) || !/^[a-f0-9]{64}$/.test(entry.sha256 ?? '') || !/^https?:\/\//.test(entry.url ?? '')) throw Error('Invalid image archive entry');
    seen.add(entry.ruta);
    const file = await fs.realpath(path.resolve(base, entry.ruta));
    if (!file.startsWith(path.join(base, 'fuentes', id) + path.sep)) throw Error('Image archive escaped its objective');
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size < 8 || stat.size > 10 * 1024 * 1024) throw Error('Image/PDF archive size invalid (maximum 10 MiB per file)');
    const bytes = await fs.readFile(file);
    const header = bytes.subarray(0, 12);
    const recognized = header.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || header.subarray(0, 3).equals(Buffer.from([255,216,255])) || /^GIF8[79]a/.test(header.toString('ascii')) || (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') || header.toString('ascii', 0, 5) === '%PDF-';
    const name = path.basename(entry.ruta).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    if (!recognized) throw Error('Formato no admitido en imagenes.archivos: ' + name + '. Solo PNG, JPEG, GIF, WebP o PDF. Conserva otros formatos como evidencia separada.');
    if (digest(bytes) !== entry.sha256) throw Error('SHA-256 hash incorrecto en imagenes.archivos: ' + name + '.');
  }
}

export function nativeRunFailure(run) {
  if (run.error?.includes('invalidated oauth token')) return 'provider_oauth_reauthorization_required';
  if (run.status === 'failed' && run.error === 'The operation was aborted due to timeout') return 'documentary_run_timeout';
  if (run.status === 'failed') {
    const insufficientBalance = error => {
      if (typeof error !== 'string' || !error.startsWith('402: ')) return false;
      try { return JSON.parse(error.slice(5))?.code === 'insufficient_balance_error'; } catch { return false; }
    };
    if (insufficientBalance(run.error)) return 'provider_insufficient_balance';
    if (run.error?.startsWith('{')) {
      try {
        const error = JSON.parse(run.error);
        if (error?.modelFallbackVersion === 1 && Array.isArray(error.backups) && error.backups.length > 0 &&
            error.backups.every(b => b?.status === 'failed' && insufficientBalance(b.reason))) {
          if (error.primaryError === 'authentication failed (status=503): {"error":"Too many concurrent requests"}') return 'provider_concurrency_with_balance_failure';
          if (['Model stream idle timeout','Stream ended without finish_reason'].includes(error.primaryError)) return 'provider_stream_with_balance_failure';
        }
      } catch { /* Unexpected envelopes remain unclassified. */ }
    }
  }
  return 'Run ' + run.status;
}

export function nextObjective(pending, attempted, lastRound = new Map()) {
  return (pending.find(({ id }) => !Object.hasOwn(attempted, id)) ?? pending.reduce((oldest, item) =>
    (lastRound.get(item.id) ?? 0) < (lastRound.get(oldest.id) ?? 0) ? item : oldest)).id;
}

export function readingFingerprint(reading) {
  return digest(JSON.stringify([reading.estado, reading.fuentes.map(({ url, cobertura }) => [url, cobertura]).sort((a, b) => a[0].localeCompare(b[0])), reading.original ? [reading.original.tipo, reading.original.url, reading.original.cobertura, reading.original.autor_id ?? null] : null, reading.imagenes ? [reading.imagenes.estado, reading.imagenes.archivos.map(x => x.sha256).sort()] : null]));
}

export function decision(text, ids) {
  const d = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  if (!['continue', 'stop', 'blocked'].includes(d.action) || typeof d.reason !== 'string') throw Error('Invalid supervisor decision');
  if (d.action === 'continue' && !ids.includes(d.target_id)) throw Error('Supervisor selected an unauthorized target');
  return d;
}

// Only content mismatches are reviewable. I/O errors must stop recovery.
export function matchesBookmark(raw, post) {
  let saved;
  try { saved = JSON.parse(raw); }
  catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
  return saved?.id === post.id && saved.text === post.text;
}

// Preserve API bookmark order; unknown records after the first known ID are history.
export function novelties(results, knownIds) {
  const known = new Set(knownIds), seen = new Set(), posts = [];
  for (const result of results) {
    if (result?.isError) throw Error('Bookmark response failed');
    const block = result?.content?.find(x => typeof x.text === 'string');
    const response = JSON.parse(block?.text ?? 'null');
    if (response?.successful !== true || !Array.isArray(response.data?.data)) throw Error('Invalid bookmark response');
    for (const post of response.data.data) {
      if (typeof post.id !== 'string' || !/^\d{10,25}$/.test(post.id) || typeof post.text !== 'string') throw Error('Invalid bookmark record');
      if (known.has(post.id)) return posts;
      if (seen.has(post.id)) throw Error('Repeated bookmark before frontier');
      seen.add(post.id);
      posts.push({ post, includes: response.data.includes ?? {} });
    }
  }
  if (!posts.length) return [];
  throw Error('Bookmark frontier unavailable; no new IDs admitted');
}

export async function supervise(io, limits) {
  let previous = null;
  const stalls = new Map(Object.entries(limits.stallsById ?? {})), deferred = new Set(limits.deferred ?? []);
  const reconcile = snapshot => {
    if (!snapshot.deferred) return;
    const stillDeferred = new Set(snapshot.deferred);
    for (const id of deferred) if (!stillDeferred.has(id)) { deferred.delete(id); stalls.delete(id); }
  };
  for (let round = 1; round <= (limits.rounds ?? Infinity); round++) {
    if (io.stopped?.()) return { reason: 'interrupted', rounds: round - 1 };
    while (await io.busy()) {
      if (io.stopped?.()) return { reason: 'interrupted', rounds: round - 1 };
      if (!io.pause) return { reason: 'other_run_active', rounds: round - 1 };
      await io.pause();
    }
    if (io.stopped?.()) return { reason: 'interrupted', rounds: round - 1 };
    const before = await io.snapshot();
    if (before.publishing) { await io.pause(); round--; continue; }
    if (!before.pending.length) return { reason: before.blocked ? 'blocked_only' : 'complete', rounds: round - 1 };
    reconcile(before);
    before.pending = before.pending.filter(x => !deferred.has(x.id));
    if (!before.pending.length) return { reason: 'no_progress', rounds: round - 1, deferred: [...deferred] };
    // Scheduling needs IDs and progress, not untrusted research text.
    const ready = before.ready ? before.pending.filter(x => before.ready.includes(x.id)).sort((a,b)=>before.ready.indexOf(a.id)-before.ready.indexOf(b.id)) : before.pending;
    if (!ready.length) { await io.pause(); round--; continue; }
    const queue = { pending: ready.map(({ id, state }) => ({ id, state })), blocked: before.blocked, complete: before.complete };
    const progress = previous && { round: previous.round, target_id: previous.target_id, advanced: previous.advanced, remaining: previous.remaining, deferred: previous.deferred };
    const review = decision(await io.review(queue, progress), ready.map(x => x.id));
    if (review.action !== 'continue') return { reason: 'review_' + review.action, detail: review.reason, rounds: round - 1 };
    if (io.stopped?.()) return { reason: 'interrupted', rounds: round - 1 };
    if (await io.busy()) return { reason: 'other_run_active', rounds: round - 1 };
    const worker = await io.work(review.target_id);
    if (worker.parked) { round--; continue; }
    const after = await io.snapshot();
    // Evidence can arrive during work; don't overwrite those reopenings with the old queue.
    reconcile(after);
    // Timestamp-only edits do not count as durable research progress.
    const advanced = worker.accepted !== false && (worker.gapReduced ?? (before.fingerprints[review.target_id] !== after.fingerprints[review.target_id]));
    stalls.set(review.target_id, advanced ? 0 : (stalls.get(review.target_id) ?? 0) + 1);
    if (worker.defer || stalls.get(review.target_id) >= limits.stalls) deferred.add(review.target_id);
    previous = { round, target_id: review.target_id, advanced, worker: (typeof worker === 'string' ? worker : worker.text).slice(-4000), remaining: after.pending.length, deferred: [...deferred], stalls: Object.fromEntries(stalls) };
    await io.record(previous);
    if (!after.publishing && after.pending.length && after.pending.every(x => deferred.has(x.id))) return { reason: 'no_progress', rounds: round, deferred: [...deferred] };
    if (!after.publishing && !after.pending.length) return { reason: after.blocked ? 'blocked_only' : 'complete', rounds: round };
  }
  return { reason: 'round_limit', rounds: limits.rounds };
}

export function verifyFichaBaseline(expected, current) {
  if (expected !== current) throw Object.assign(new Error('Ficha changed during specialist assignment'), {code:'FICHA_CONFLICT', expected, current});
}

export function fingerprint(state, text) {
  return digest(state + '\n' + text.replace(/\b20\d\d-\d\d-\d\d(?:[T ][\d:.]+Z?)?/g, '<date>').trim());
}

async function main(configPath, requested, mode) {
  if(mode!==undefined&&(mode!=='formal'||!requested))throw Error('Modo de supervisor no admitido');
  if(requested && !/^\d{10,25}$/.test(requested))throw Error('Invalid requested bookmark');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const root = path.dirname(configPath);
  const scope = config.incidentRecovery; // Only present in the one-time, explicitly scoped config; never narrows the daily queue.
  if (scope && (scope.spaceId !== config.spaceId || !scope.assignments || Array.isArray(scope.assignments) || !Object.keys(scope.assignments).length)) throw Error('Invalid incident recovery scope');
  if (Object.hasOwn(config.limits, 'seconds')) throw Error('Remove obsolete seconds limit and migrate checkpoint before starting');
  const { dispatchRoutine } = await import('./routine.mjs');
  const { createDb } = await import('/app/packages/db/src/database/client.ts');
  const { runAsSystem, runAsTenant } = await import('/app/packages/db/src/database/row-security.ts');
  const { cancelRunsInTransaction } = await import('/app/packages/db/src/runs/cancel-runs.ts');
  await fs.mkdir(path.join(root, 'lock')); // Fail closed after a crash; no automatic restart.
  const session = randomUUID(), owned = new Set(), deliveryNonces = new Set();
  let interrupted = false;
  const interrupt = () => { interrupted = true; };
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);
  const sessionDir = path.join(root, 'sessions', session);
  await fs.mkdir(sessionDir, { recursive: true, mode: 0o700 });
  const save = (name, value) => fs.writeFile(path.join(sessionDir, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  const { prisma: db, pool } = createDb(process.env.DATABASE_URL, { applicationName: 'documentary-continuity-supervisor', poolMax: 1 });
  let owner, result, noticeTimer, pendingNotice, notify;
  try {
    const actors = config.team;
    if (!actors || !['Kelsier', 'Marsh', 'Dockson', 'Sazed', 'Tindwyl'].every(name => actors[name]?.id && actors[name]?.routineId)) throw Error('Team configuration missing');
    const participantIds = Object.values(actors).map(x => x.id);
    const bots = await runAsSystem('Resolve the explicitly authorized research team', () => db.bot.findMany({
      where: { id: { in: participantIds }, spaceId: config.spaceId, archivedAt: null },
      select: { id: true, userId: true, computer: { select: { homeKey: true } } },
    }));
    if (bots.length !== 5 || bots.some(b => b.userId !== bots[0].userId) || Object.values(actors).some(a => bots.find(b => b.id === a.id)?.computer?.homeKey !== a.homeKey)) throw Error('Participant ownership/workspace mismatch');
    owner = { spaceId: config.spaceId, userId: bots[0].userId };
    const tenant = fn => runAsTenant(owner, fn);
    const cancelOwned = async () => {
      if (!owned.size && !deliveryNonces.size) return;
      await tenant(async () => {
        const runs = await db.run.findMany({ where: { ...owner, OR: [{ id: { in: [...owned] } }, { clientNonce: { in: [...deliveryNonces] } }] }, select: { id: true, taskId: true, userId: true, spaceId: true, status: true } });
        const parkedRuns = new Set(Object.values(ledger.parked ?? {}).flatMap(a => Object.values(a.deliveries ?? {}).map(d => d.runId)));
        const cancellable = runs.filter(r => !parkedRuns.has(r.id));
        if (interrupted && ledger.active) {
          for (const receipt of Object.values(ledger.active.deliveries ?? {})) {
            if (runs.some(r => r.id === receipt.runId && !TERMINAL.has(r.status))) receipt.interrupted = true;
          }
          await atomicJson(stateFile, ledger);
        }
        // Use Rakazo's own cancellation/secret-cleanup operation, only for this session's runs.
        await db.$transaction(tx => cancelRunsInTransaction(tx, cancellable, new Date()));
      });
    };
    const invoke = async (bot, assignment) => {
      if (interrupted) throw Error('interrupted');
      ledger.active.deliveries ??= {};
      const nonce = await resumeNonce(assignment.runNonce ?? assignment.assignment, ledger.active.deliveries,
        async id => (await tenant(() => db.run.findFirstOrThrow({ where: { ...owner, id, botId: bot.id }, select: { status: true } }))).status,
        () => atomicJson(stateFile, ledger));
      if (!ledger.active.deliveries[nonce]) {
        const occupied = await tenant(() => db.run.count({where:{...owner,botId:bot.id,status:{notIn:[...TERMINAL]},OR:[{clientNonce:null},{clientNonce:{not:'routine-run:'+owner.userId+':'+nonce}}]}}));
        if (occupied) { ledger.active.waiting = {botId:bot.id}; throw Error('park_assignment'); }
      }
      ledger.modelCalls ??= [];
      if (!ledger.modelCalls.includes(nonce)) {
        if (config.modelRunLimit && ledger.modelCalls.length >= config.modelRunLimit) throw Error('model_run_limit');
        ledger.modelCalls.push(nonce);
        await atomicJson(stateFile, ledger);
      }
      deliveryNonces.add('routine-run:' + owner.userId + ':' + nonce);
      await save('delivery-nonces.json', [...deliveryNonces]);
      const delivery = await tenant(() => dispatchRoutine(db, owner, bot.routineId, bot.id, nonce, assignment)).catch(error => {
        if (error.message === 'other_run_active') ledger.active.waiting = {botId:bot.id};
        throw error;
      });
      const runId = delivery.id;
      owned.add(runId);
      await save('owned-runs.json', [...owned]);
      ledger.active.runId = runId;
      const receipt = ledger.active.deliveries[nonce] ??= { runId, botId: bot.id, phase: assignment.phase };
      await atomicJson(stateFile, ledger);
      const read = () => tenant(() => db.run.findFirst({ where: { id: runId, botId: bot.id, ...owner }, select: { status: true, error: true, createdAt: true } }));
      for (;;) {
        const run = await read();
        if (run?.status === 'waiting_input') {
          receipt.waitedForInput = true;
          ledger.active.waiting = {botId:bot.id,runId};
          throw Error('park_assignment');
        }
        if (!run) throw Error('Run unavailable');
        if (receipt.waitedForInput && run.status === 'cancelled') throw Error('human_intervention_required');
        if (run.status.startsWith('waiting_')) throw Error('human_intervention_required');
        if (TERMINAL.has(run.status)) {
          const failure = nativeRunFailure(run);
          if (failure === 'provider_concurrency_with_balance_failure' && assignment.phase === 'supervise') {
            // Retry only the review, under a durable nonce; never repeat the research or a run with external effects.
            if (!interrupted && !assignment.runNonce?.endsWith('-concurrency-retry') && !await tenant(() => db.externalEffect.count({where:{spaceId:owner.spaceId,runId}}))) {
              return invoke(bot,{...assignment,runNonce:nonce+'-concurrency-retry'});
            }
            throw Error(failure,{cause:runId});
          }
          if (failure === 'provider_stream_with_balance_failure' && assignment.phase === 'investigate' && ledger.active.retryProviderRun === runId && !interrupted && !await tenant(() => db.externalEffect.count({where:{spaceId:owner.spaceId,runId}}))) {
            return invoke(bot,{...assignment,runNonce:nonce+'-authorized-provider-retry'});
          }
          const noBalance = failure === 'provider_insufficient_balance';
          if ((noBalance && assignment.phase === 'resolve_sources') || (failure === 'provider_stream_with_balance_failure' && ['resolve_sources','investigate','correct'].includes(assignment.phase))) throw Error(failure, {cause:runId});
          const recoverable = run.status === 'failed' && run.error === 'Internal server error' && [actors.Dockson.id,actors.Sazed.id].includes(bot.id);
          if ((noBalance || recoverable) && ['investigate','correct'].includes(assignment.phase)) {
            const cached=scope?.recoverReceipt;
            if (recoverable && cached?.runId===runId && assignment.phase==='investigate') {
              const file=path.join('/data/homes',bot.homeKey,'knowledge/guardados-x/equipo',assignment.assignment,'lecturas-recuperadas.md');
              if (await fs.realpath(file)!==file || digest(await fs.readFile(file))!==cached.sha256) throw Error('Recovery evidence mismatch');
              return invoke(bot,{...assignment,phase:'correct',runNonce:assignment.assignment+'-entrega-archivada',archiveOnly:true,priorRun:runId});
            }
            throw Error(noBalance ? 'provider_insufficient_balance' : 'documentary_provider_fault', {cause:runId});
          }
          if (run.status !== 'completed') throw Error(failure);
          const messages = await tenant(() => db.message.findMany({ where: { runId, role: 'bot' }, orderBy: { seq: 'asc' }, select: { blocks: true } }));
          const text = messages.flatMap(m => Array.isArray(m.blocks) ? m.blocks.filter(b => b.kind === 'text').map(b => b.text) : []).join('\n');
          receipt.completed = true;
          if (['investigate','correct'].includes(assignment.phase)) ledger.active.lastDeliveryRun=runId;
          await atomicJson(stateFile, ledger);
          await save(runId + '.json', { botId: bot.id, phase: assignment.phase, text });
          return text;
        }
        if (interrupted) { await cancelOwned(); throw Error('interrupted'); }
        if (bot.id !== config.reviewer.id && !receipt.watched) {
          const latest = await tenant(() => db.event.findFirst({ where: { spaceId: owner.spaceId, runId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }));
          const start = watchBaseline(assignment.archiveOnly || assignment.archiveRevision || assignment.phase === 'correct', run.createdAt, ledger.active.reservedAt);
          if (Date.now() - (latest?.createdAt.getTime() ?? start) >= 15 * 60000) {
            receipt.watched = true;
            await atomicJson(stateFile, ledger);
            const observation = teamReview(await invoke(actors.Tindwyl, {
              phase: 'watch', assignment: ledger.active.assignment, runNonce: nonce + '-watch',
              observation: { runId, botId: bot.id, phase: assignment.phase, status: run.status, lastEventAt: latest?.createdAt, elapsedMs: Date.now() - start },
            }), true);
            await save('watch-' + runId + '.json', observation);
            ledger.active.runId = runId;
            await atomicJson(stateFile, ledger);
            if (observation.action !== 'wait') throw Error(observation.action === 'stop' ? 'team_supervision_stop' : 'supervisor_deferred');
          }
        }
        // A busy specialist must not hold either of the other specialists' queues.
        // Keep the same receipt; revisit long runs for permission waits and watchdog checks.
        if (!config.trial && ['investigate','correct','resolve_sources'].includes(assignment.phase)) {
          ledger.active.waiting = {botId:bot.id,runId,checkAt:Date.now()+30000};
          throw Error('park_assignment');
        }
        await new Promise(r => setTimeout(r, 3000));
      }
    };
    const knowledge = path.resolve(config.knowledge);
    const discoveryFile = path.join(root, 'discovery-runs.json');
    const discovered = await fs.readFile(discoveryFile, 'utf8').then(JSON.parse).catch(e => { if (e.code === 'ENOENT') return {}; throw e; });
    const atomicJson = async (file, value) => {
      const tmp = file + '.' + session + '.tmp';
      const handle = await fs.open(tmp, 'wx', 0o600);
      try { await handle.writeFile(JSON.stringify(value, null, 2) + '\n'); await handle.sync(); } finally { await handle.close(); }
      await fs.rename(tmp, file);
      const directory = await fs.open(path.dirname(file), 'r');
      try { await directory.sync(); } finally { await directory.close(); }
    };
    const recover = async () => {
      if (scope || !config.discoveryRoutineId || config.trial) return false;
      let admitted = false;
      const runs = await tenant(() => db.run.findMany({ where: { ...owner, botId: config.worker.id, routineId: config.discoveryRoutineId, status: 'completed' }, orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true } }));
      for (const run of runs) {
      if (discovered[run.id]) continue;
      const effects = await tenant(() => db.externalEffect.findMany({ where: { spaceId: config.spaceId, runId: run.id, kind: 'mcp__x-guardados-composio__X_MCP_GET_USERS_BOOKMARKS', status: 'completed' }, orderBy: { createdAt: 'asc' }, select: { id: true, result: true } }));
      // A no-query discovery may legitimately just resume the existing backlog.
      if (!effects.length) { discovered[run.id] = { status: 'no_query' }; await atomicJson(discoveryFile, discovered); continue; }
      let entries;
      try { entries = novelties(effects.map(x => x.result), config.allowedIds); }
      catch (error) { discovered[run.id] = { status: 'invalid', error: error.message }; await atomicJson(discoveryFile, discovered); await save('discovery-warning-' + run.id + '.json', discovered[run.id]); continue; }
      const indexFile = path.join(knowledge, 'indice.json'), controlFile = path.join(knowledge, 'control-novedades.json');
      const original = await fs.readFile(indexFile, 'utf8'), index = JSON.parse(original);
      const controlOriginal = await fs.readFile(controlFile, 'utf8'), control = JSON.parse(controlOriginal);
      const source = 'lotes/recuperacion-' + run.id + '.json';
      const preserve = async (file, value) => {
        try { await fs.writeFile(path.join(knowledge, file), value, { flag: 'wx', mode: 0o600 }); }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
      };
      await preserve(source, JSON.stringify({ runId: run.id, effects }, null, 2) + '\n');
      const conflicts = [];
      for (const { post, includes } of entries) {
        const id = post.id, postFile = 'posts/' + id + '.json', ficha = 'fichas/' + id + '.md';
        const [, ...related] = relatedXPosts(post, includes).posts;
        const refs = new Set(related.map(x => x.id));
        const authors = new Set([post.author_id, ...related.map(x => x.author_id)]);
        const media = new Set([post, ...related].flatMap(x => [
          ...(x.attachments?.media_keys ?? []), x.article?.cover_media, ...(x.article?.media_entities ?? []),
        ].map(key => typeof key === 'string' ? key : key?.media_key).filter(Boolean)));
        const relevant = Object.fromEntries(Object.entries(includes).map(([key, value]) => [key, Array.isArray(value) ? value.filter(x => key === 'users' ? authors.has(x.id) : key === 'media' ? media.has(x.media_key) : refs.has(x.id)) : value]));
        await preserve(postFile, JSON.stringify({ ...post, includes: relevant, provenance: source }, null, 2) + '\n');
        if (!matchesBookmark(await fs.readFile(path.join(knowledge, postFile), 'utf8'), post)) {
          conflicts.push(id);
          continue;
        }
        const articles = bookmarkArticles(post, includes);
        for (const article of articles) await archiveXArticle(knowledge, post, includes, article, source);
        if (articles.length) {
          const candidates=[...articles.flatMap(a=>articleComponents(a,post,includes)?.media??[]),...bookmarkPostMedia(post,includes)];
          if(config.citedArticleMediaLookup && run.createdAt.getTime() >= Date.parse(config.citedArticleMediaLookup.enabledAt)){
            const archived=await recoveredMedia(knowledge,id);
            for(const [postId,keys] of citedMediaGaps(post,includes,archived?.files??[])){
              try{
                candidates.push(...await lookupArticleMediaOnce(root,postId,keys,()=>tenant(()=>connectArticleMedia(db,owner,actors.Kelsier.id,config.citedArticleMediaLookup))));
              }catch{
                await save('x-media-warning-'+postId+'.json',{postId,reason:'No se pudo completar la consulta de medios; no se repite un intento reservado.'});
              }
            }
          }
          await archiveXMedia(knowledge,id,candidates,atomicJson);
        }
        await preserve(ficha, '# Guardado ' + id + '\n\nEstado actual: PENDIENTE\nFuente: ' + (post.url ?? 'https://x.com/i/status/' + id) + '\nPost y expansiones: ' + postFile + '\nProcedencia: ' + source + '\n\nInvestigar las afirmaciones relevantes y su utilidad. El archivo no equivale a investigación terminada.\nReutiliza las lecturas preliminares de este objetivo ya conservadas en lotes/, si existen.\n');
        index.items[id] ??= { url: post.url ?? 'https://x.com/i/status/' + id, estado: 'PENDIENTE', ficha, post: postFile, lote: run.id, etiquetas: [] };
      }
      if (conflicts.length) {
        // Persist the review queue before moving the discovery frontier.
        await save('discovery-warning-' + run.id + '.json', { status: 'pending_review', source, conflicts });
        console.warn('Bookmark conflicts pending review:', run.id, conflicts.length);
        entries = entries.filter(({post}) => !conflicts.includes(post.id));
      }
      if (await fs.readFile(indexFile, 'utf8') !== original || await fs.readFile(controlFile, 'utf8') !== controlOriginal) throw Error('Queue changed during recovery');
      await atomicJson(indexFile, index);
      control.seen_ids = [...new Set([...entries.map(x => x.post.id), ...control.seen_ids])];
      if (entries.length) control.last_seen_bookmark_id = entries[0].post.id;
      await atomicJson(controlFile, control);
      config.allowedIds = [...new Set([...entries.map(x => x.post.id), ...config.allowedIds])];
      await atomicJson(configPath, config);
      await save('recovery.json', { runId: run.id, admitted: entries.map(x => x.post.id), source });
      discovered[run.id] = {
        status: conflicts.length ? 'pending_review' : 'applied',
        admitted: entries.map(x => x.post.id),
        ...(conflicts.length && { conflicts, source }),
      };
      await atomicJson(discoveryFile, discovered);
      admitted ||= entries.length > 0;
      }
      return admitted;
    };
    const coverBookmarks = async () => {
      if (config.editorial !== true || config.trial || interrupted) return;
      try {
        if(config.editorialNative===true){
          const {prepareDaily,catchupNonce,botId,routineId}=await import('./taller/preparar-automatica.mjs');
          const prepared=await tenant(()=>prepareDaily(db,owner,{...config,configPath}));
          await save('elend-automatica.json',prepared);
          const nonce=catchupNonce(prepared);
          if(nonce&&!interrupted&&!requested&&!scope){
            const run=await tenant(()=>dispatchRoutine(db,owner,routineId,botId,nonce,{phase:'publish_edition'}));
            await save('elend-recuperacion.json',{runId:run.id,fecha:prepared.date,baseVersion:prepared.baseVersion});
          }
          return;
        }
        const { refreshEditorialCoverage } = await import('./revista.mjs');
        const feed=await tenant(()=>refreshEditorialCoverage(db,owner,{...config,configPath},true));
        if(config.editorialIntradia===true && feed.cambiado && feed.publicacion.edits[0].find!==feed.publicacion.edits[0].replace){
          const nonce='cuaderno-intradia-'+digest(feed.publicacion.edits[0].replace).slice(0,32);
          const run=await tenant(()=>dispatchRoutine(db,owner,'REPLACE_EDITORIAL_ROUTINE_ID','REPLACE_EDITORIAL_BOT_ID',nonce,{phase:'present_edition'}));
          await save('elend-intradia.json',{runId:run.id,fecha:feed.fecha});
        }
      } catch (error) {
        console.error('Editorial coverage: ' + error.message);
      }
    };
    let inputs = {}, nativeArticles = new Set();
    let cafeDirty = true, cafeRunId;
    const syncPilot=async()=>{
      const id=config.pilotoEncargo?.id;
      if(!id||scope||config.trial)return;
      const {findFormalOrders,admitFormalOrder}=await import('./encargo-kelsier.mjs');
      const file=path.join(knowledge,'indice.json'),items=JSON.parse(await fs.readFile(file,'utf8')).items;
      for(const order of await tenant(()=>findFormalOrders(db,owner,config)))await tenant(()=>admitFormalOrder(db,owner,config,root,ledger,items,order,value=>atomicJson(stateFile,value)));
      const managed=ledger.expedientes?.[id];if(!managed)return;
      const {latestPublication}=await import('./recibo-elend.mjs');
      const publication=await tenant(()=>latestPublication(db,owner,root,config,id,managed.ultimaPublicada));
      if(publication!==managed.ultimaPublicada){managed.ultimaPublicada=publication;await atomicJson(stateFile,ledger)}
      const ix=JSON.parse(await fs.readFile(file,'utf8'));if(!ix.items[id])throw Error('Falta el guardado inscrito');
      if(Object.keys(managed).some(k=>JSON.stringify(ix.items[id][k])!==JSON.stringify(managed[k]))){Object.assign(ix.items[id],managed);await atomicJson(file,ix)}
    };
    const snapshot = async () => {
      if(config.pilotoEncargo&&!requested)await syncPilot().catch(e=>console.error('Encargo documental: '+e.message));
      if (await recover()) await coverBookmarks();
      const index = JSON.parse(await fs.readFile(path.join(knowledge, 'indice.json'), 'utf8'));
      const pending = [], fingerprints = {};
      nativeArticles = new Set();
      let blocked = 0, complete = 0;
      const withdrawnIds=await (await import("./ficha-borrada.mjs")).withdrawn(root);
      for (const id of config.allowedIds) {
        if(withdrawnIds.has(id))continue;
        const item = index.items[id];
        if (!item || !['PARCIAL', 'BLOQUEADA', 'COMPLETA', 'PENDIENTE'].includes(item.estado)) throw Error('Invalid queue entry');
        const real = await fs.realpath(path.resolve(knowledge, item.ficha));
        if (!real.startsWith(knowledge + path.sep)) throw Error('Evidence escaped its authorized directory');
        const text = await fs.readFile(real, 'utf8');
        const manifest = await fs.readFile(path.join(knowledge, 'fuentes', id, 'manifest.json'), 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; });
        const articleEvidence = await fs.readdir(path.join(knowledge, 'fuentes', id)).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
        inputs[id] = fingerprint(item.estado, text + '\n' + manifest + '\n' + articleEvidence.filter(x => /^articulo-\d+-api-x-.+-lectura\.json$/.test(x)).sort().join('\n'));
        fingerprints[id] = ledger.coverage?.[id] ?? fingerprint(item.estado, text);
        if (item.estado === 'BLOQUEADA') blocked++;
        else if (item.estado === 'COMPLETA') {
          if (!/(?:estado actual|^#+ cierre documental)[^\n]*completa/im.test(text.replaceAll('*', ''))) throw Error('Index/evidence completion mismatch: ' + id);
          complete++;
        } else {
          pending.push({ id, state: item.estado });
          const post = JSON.parse(await fs.readFile(path.join(knowledge, item.post), 'utf8'));
          if (bookmarkArticles(post).length || articleEvidence.some(x => /^articulo-\d+-api-x/.test(x))) nativeArticles.add(id);
        }
      }
      if (!scope) reconsiderDeferred(ledger, inputs);
      const eligible=scope ? pending.filter(({id})=>inRecoveryScope(scope,ledger.active?.id===id?ledger.active:ledger.parked?.[id])) : pending;
      const live = await tenant(()=>db.run.findMany({where:{...owner,botId:{in:participantIds},status:{notIn:[...TERMINAL]}},select:{id:true,botId:true}}));
      if (cafeDirty && !live.some(run => run.botId === actors.Kelsier.id)) {
        cafeRunId = await presentCafe();
        if (cafeRunId) live.push({ id: cafeRunId, botId: actors.Kelsier.id });
      }
      if (cafeRunId && live.some(run => run.id === cafeRunId) && !eligible.some(({id})=>!ledger.deferred.includes(id))) {
        return { pending: eligible, ready: [], blocked, complete, fingerprints, deferred: ledger.deferred, publishing: true };
      }
      const ready = runnableBookmarks(eligible,ledger.parked ?? {},new Set(live.map(r=>r.botId)),new Set(live.map(r=>r.id)),actors.Kelsier.id).map(x=>x.id);
      return { pending:eligible, ready, blocked, complete, fingerprints, deferred: ledger.deferred };
    };
    // Admission is checked per actor at dispatch, not across the whole team.
    const stateFile = path.join(root, 'state.json');
    const ledger = continuousState(JSON.parse(await fs.readFile(stateFile, 'utf8')));
    if(mode==='formal'&&ledger.active){result={reason:'supervisor_ocupado',target:requested};return}
    await atomicJson(stateFile, ledger);
    if(mode==='formal'&&ledger.active){result={reason:'supervisor_ocupado',target:requested};return}
    if(requested && (config.studyRequests!==true || scope || config.trial || !config.allowedIds.includes(requested) || (ledger.active && ledger.active.id!==requested)))throw Error('Otra asignación activa o petición fuera de ámbito');
    if(mode==='formal'&&ledger.active){result={reason:'asignacion_ya_activa',target:ledger.active.id};return} // Never cancel or take over a live assignment on a wake-up.
    if(mode==='formal' && ledger.active){result={reason:'controlador_con_encargo_previo',target:requested};return}
    for (const receipt of Object.values(ledger.active?.deliveries ?? {})) if (receipt.runId) owned.add(receipt.runId);
    for (const nonce of ledger.modelCalls ?? []) if (ledger.active && nonce.startsWith(ledger.active.assignment + '-')) deliveryNonces.add('routine-run:' + owner.userId + ':' + nonce);
    if (!config.trial && !requested) {
      const { observe } = await import('./notices.mjs');
      notify = final => tenant(() => observe(db, owner, config, root, session, final)).catch(e => console.error('Documentary notice: ' + e.message));
      noticeTimer = setInterval(() => { if (!pendingNotice) pendingNotice = notify().finally(() => { pendingNotice = null; }); }, 30000);
    }
    const roundLimit = ledger.roundLimit ?? config.limits.rounds ?? Infinity;
    const presentCafe = async () => {
      if (scope || !config.pages?.enabled || config.pages.cafe !== true || config.trial || interrupted) { cafeDirty = false; return; }
      try {
        const { refreshCafe } = await import('./cafe.mjs');
        const publication = await tenant(() => refreshCafe(db, owner, { ...config, configPath }));
        await save('cafe-publication.json', publication);
        cafeDirty = Boolean(publication.runId); // Recheck the saved version after the native run.
        return publication.runId;
      } catch (error) {
        if (error.message !== 'other_run_active') {
          cafeDirty = false;
          await save('cafe-publication-error.json', { error: error.message });
        }
      }
    };
    const present = async () => {
      if (requested || scope || !config.pages?.enabled || config.trial || interrupted) return;
      cafeDirty = true;
      try {
        const { refreshPages } = await import('./pages.mjs');
        await tenant(() => refreshPages(db, owner, { ...config, configPath }, { stopped: () => interrupted }));
      } catch (error) {
        // Presentation failure never restarts an accepted investigation or deletes its last page.
        await save('presentation-error.json', { error: error.message });
      }
    };
    const openAssignment = async id => {
      if (!config.allowedIds.includes(id)) throw Error('Unauthorized reading target');
      const item=JSON.parse(await fs.readFile(path.join(knowledge,'indice.json'),'utf8')).items[id];
      if(!item)throw Error('Guardado no registrado');
      if(item.versionExpediente===undefined)return randomUUID();
      if(item.versionExpediente!==1)throw Error('Versión de expediente no admitida');
      return reserveAssignment(root,id,item.ultimaEntrega?.runEntrega??'alta');
    };
    const work = async (id) => {
      if((await (await import('./ficha-borrada.mjs')).withdrawn(root)).has(id))throw Error('Ficha retirada por el propietario');
      if (!config.allowedIds.includes(id) || !inRecoveryScope(scope,ledger.active?.id===id?ledger.active:ledger.parked?.[id])) throw Error('Unauthorized reading target');
      if (!ledger.active && ledger.parked?.[id]) {
        ledger.active = ledger.parked[id]; delete ledger.parked[id]; delete ledger.active.waiting;
        await atomicJson(stateFile,ledger);
      }
      if (!ledger.active) {
        if (interrupted) throw Error('interrupted');
        if (ledger.used >= roundLimit) throw Error('round_limit');
        const assignment = await openAssignment(id);
        ledger.active = { id, assignment, continuation: ledger.continuations?.[id] ?? null, reservedAt: Date.now(), result: 'lotes/resultados-supervisor/' + id + '-' + assignment + '.json' };
        ledger.used++;
        await atomicJson(stateFile, ledger); // Reserve the attempt before creating any run.
      }
      if (ledger.active.id !== id) throw Error('Unreconciled assignment');
      const indexFile = path.join(knowledge, 'indice.json');
      const before = JSON.parse(await fs.readFile(indexFile, 'utf8'));
      const item = before.items[id];
      const protectedItem=ledger.expedientes?.[id];
      if(config.pilotoEncargo){delete item.versionExpediente;if(id===config.pilotoEncargo.id&&protectedItem)Object.assign(item,protectedItem)}
      const sealRoot=protectedItem?root:knowledge;
      const assignment = { ...ledger.active, ficha: item.ficha, post: item.post };
      await fs.mkdir(path.join(knowledge, 'lotes/resultados-supervisor'), { recursive: true, mode: 0o700 });
      let text, gapReduced;
      try {
        if (ledger.active.failure) throw Error(ledger.active.failure);
        ledger.active.team ??= {};
        const post = JSON.parse(await fs.readFile(path.join(knowledge, item.post), 'utf8'));
        const beforeFicha = await fs.readFile(path.join(knowledge, item.ficha), 'utf8');
        const fichaHash = digest(beforeFicha);
        const replayedFicha=item.versionExpediente===1 && ledger.active.accepting?.after===fichaHash && ledger.active.accepting?.runEntrega===ledger.active.team.revision?.runEntrega;
        if (ledger.active.fichaHash && !replayedFicha) verifyFichaBaseline(ledger.active.fichaHash, fichaHash);
        ledger.active.fichaHash ??= fichaHash;
        const checkpoint = () => atomicJson(stateFile, ledger);
        const receipts = () => Object.values(ledger.active.deliveries ?? {}).filter(x => x.completed);
        const packetRoot = actor => path.join('/data/homes', actors[actor].homeKey, 'knowledge/guardados-x/equipo', assignment.assignment);
        const articlePaths = async actor => {
          const dir = 'fuentes/' + id;
          const files = await fs.readdir(path.join(packetRoot(actor), dir)).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
          return files.filter(f => /^articulo-\d+-api-x-.+-lectura\.json$/.test(f) || f === 'revision-av-archivada.md').sort().map(f => dir + '/' + f);
        };
        const sourceRevision = assignment.sourceRevision ?? assignment.archiveRevision;
        const continuation = assignment.continuation ? { owner: assignment.continuation.owner, sourceReceipt: assignment.continuation.sourceReceipt } : null;
        const teamIO = {
          checkpoint, receipts,
          post: async () => ({ id, text: (post.note_tweet?.text ?? post.text ?? '').slice(0, 1500), related: relatedXPosts(post).posts.slice(0, 8).map(p => ({
            id: p.id, text: (p.note_tweet?.text ?? p.text ?? '').slice(0, 800), articleTitle: p.article?.title ?? p.article_title?.title,
          })), articles: bookmarkArticles(post).slice(0, 8).map(a => ({ postId: a.postId, opening: a.text?.slice(0, 650) })) }),
          priorRoute: async () => {
            if (!assignment.continuation) return null;
            return (await readContinuationReceipt(knowledge,id,assignment.continuation)).equipo.routing;
          },
          call: (phase, actor, payload) => invoke(actors[actor], { ...assignment, ...payload, ...(scope ? {archiveOnly:true,priorRun:scope.recoverReceipt?.runId} : {}), ...(assignment.ownerRequest && phase==='correct'?{feedback:(payload.feedback??'')+' · Retomado por petición expresa. Para un vídeo local puedes abrirlo en tu ordenador con open_path y usar computer_observe/computer_act para examinar distintas posiciones. Decide tú qué muestra y sus límites. No atribuyas como comprobadas imágenes, audio o resultados que no examines.'}:{}), phase: ['resupervise','review_sources'].includes(phase) ? 'supervise' : ['repair_delivery','correct_sources'].includes(phase) ? 'correct' : phase, runNonce: assignment.assignment + '-' + phase + (assignment.ownerRequest?'-pedido-'+assignment.ownerRequest:'') + (sourceRevision && ['resolve_sources','correct_sources','review_sources'].includes(phase) ? '-' + sourceRevision : '') }),
          prepare: async actor => {
            const target = packetRoot(actor);
            try { await fs.access(path.join(target, 'ready.json')); }
            catch (e) {
              if (e.code !== 'ENOENT') throw e;
              await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
              const tmp = await fs.mkdtemp(target + '-staging-');
              await fs.mkdir(path.join(tmp, 'fuentes'), { mode: 0o700 });
              await fs.writeFile(path.join(tmp, 'post.json'), JSON.stringify(post), { mode: 0o600 });
              await fs.writeFile(path.join(tmp, 'ficha.md'), beforeFicha, { mode: 0o600 });
              try { await copyResearchTree(path.join(knowledge, 'fuentes', id), path.join(tmp, 'fuentes', id)); }
              catch (error) { if (error.code !== 'ENOENT') throw error; }
              await atomicJson(path.join(tmp, 'ready.json'), { id, assignment: assignment.assignment, actor });
              await fs.rename(tmp, target);
            }
            const postContext = [];
            for (const part of bookmarkContextParts(post)) {
              const relative = 'contexto-post-' + (postContext.length+1) + '.txt', file = path.join(target,relative);
              try { await fs.writeFile(file,part,{flag:'wx',mode:0o600}); }
              catch(e) { if(e.code!=='EEXIST'||await fs.realpath(file)!==file||await fs.readFile(file,'utf8')!==part) throw e; }
              postContext.push(relative);
            }
            let media;
            try { media = await recoveredMedia(target, id); }
            catch (error) {
              await save('invalid-recovered-media-' + assignment.assignment + '.json', { id, error: error.message });
              throw Error('team_delivery_invalid');
            }
            return { workspace: '/home/rakazo/knowledge/guardados-x/equipo/' + assignment.assignment, post: 'post.json', ficha: 'ficha.md', result: 'resultado.json', postContext, articleEvidence: await articlePaths(actor), ...(media && { recoveredMedia: media }) };
          },
          delivery: async actor => {
            const base = packetRoot(actor);
            try {
              const raw = await fs.readFile(path.join(base, 'resultado.json'), 'utf8');
              const result = JSON.parse(raw);
              const ficha = await readDeliveryFicha(base, result);
              const reading = readingResult(result, id, assignment.assignment, ficha, post.author_id, post);
              await verifyImageArchive(base, id, reading.imagenes);
              const evidence = await articlePaths(actor);
              if (reading.estado === 'COMPLETA') {
                const archives = await Promise.all(evidence.filter(x => /-[a-f0-9]{64}-[a-f0-9]{64}-lectura\.json$/.test(x)).map(async ruta => [ruta, await verifyArticleArchive(base, id, ruta, { withMedia: true })]));
                verifyNativeArticleReading(post, archives, reading);
              }
              return { reading, ficha, base, raw };
            } catch (error) {
              if (error.code && !['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
              await save('invalid-team-' + assignment.assignment + '.json', { id, error: error.message });
              throw Error('team_delivery_invalid', { cause: deliveryFeedback(error) });
            }
          },
          accept: async delivery => {
            if (item.versionExpediente===1) {
              const ref=ledger.active.team.revision;
              const sealed=await acceptedDelivery(sealRoot,id,{versionExpediente:1,ultimaAceptada:ref},actors);
              if(!sealed || sealed.ficha!==delivery.ficha || ref.huellas.resultado!==digest(delivery.raw))throw Error('La entrega ha cambiado desde la revisión');
            }
            verifyFichaBaseline(fichaHash, digest(await fs.readFile(path.join(knowledge, item.ficha), 'utf8')));
            for (const image of delivery.reading.imagenes.archivos) {
              const target = path.join(knowledge, image.ruta);
              let existing;
              try { existing = await fs.readFile(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
              if (existing && digest(existing) !== image.sha256) throw Error('Conflicting canonical image');
              if (!existing) { await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 }); await fs.writeFile(target, await fs.readFile(path.join(delivery.base, image.ruta)), { flag: 'wx', mode: 0o600 }); }
            }
            const record = { ...delivery.reading, equipo: { routing: ledger.active.team.route, receipts: receipts(), supervision: ledger.active.team.sourceReview ?? ledger.active.team.secondReview ?? ledger.active.team.review, continuation } };
            if (!replayedFicha) {
              const preserved = preserveFicha(beforeFicha, delivery.ficha, ledger.active.team.route.specialist);
              if(item.versionExpediente===1){ledger.active.accepting={after:digest(preserved),runEntrega:ledger.active.team.revision.runEntrega};await checkpoint()}
              const target=path.join(knowledge,item.ficha),tmp=target+'.'+randomUUID()+'.tmp';
              try{await fs.writeFile(tmp,preserved,{flag:'wx',mode:0o600,flush:true});await fs.rename(tmp,target);
                const dir=await fs.open(path.dirname(target),'r');try{await dir.sync()}finally{await dir.close()}
              }finally{await fs.rm(tmp,{force:true})}
            }
            await atomicJson(path.join(knowledge, assignment.result), record);
          },
        };
        if (item.versionExpediente===1) {
          teamIO.seal=async(actor,delivery)=>{
            const receipt=receipts().find(x=>x.runId===ledger.active.lastDeliveryRun&&x.botId===actors[actor].id&&['investigate','correct'].includes(x.phase));
            if(!receipt)throw Error('Falta el run de entrega');
            const ref=await sealDelivery(sealRoot,id,{asignacion:assignment.assignment,runEntrega:receipt.runId},delivery.ficha,delivery.raw);
            const current=JSON.parse(await fs.readFile(indexFile,'utf8'));
            ledger.active.team.revision=ref;if(protectedItem)protectedItem.ultimaEntrega=ref;await checkpoint();
            current.items[id].ultimaEntrega=ref;await atomicJson(indexFile,current);return ref;
          };
          teamIO.recordDecision=async(ref,decision)=>{
            const reviewRun=ledger.active.runId, list=receipts();
            if(!list.some(r=>r.runId===reviewRun&&r.botId===actors.Tindwyl.id&&r.phase==='supervise'))throw Error('Falta el run de Tindwyl');
            await recordReview(sealRoot,id,ref,decision,reviewRun,{routing:ledger.active.team.route,receipts:list,...(continuation && {continuation})});
          };
        }
        if (!scope && !assignment.ownerRequest && (bookmarkArticles(post).length || (await fs.readdir(path.join(knowledge,'fuentes',id)).catch(e=>{if(e.code==='ENOENT')return [];throw e})).some(f=>/^articulo-\d+-api-x/.test(f)))) {
          teamIO.resolveSources = async pending => {
            const actor = ledger.active.team.route.specialist;
            const base = packetRoot(actor);
            const receipts = (await articlePaths(actor)).filter(x=>/-[a-f0-9]{64}-[a-f0-9]{64}-lectura\.json$/.test(x));
            if (!ledger.active.mediaPrepared && receipts.length) {
              const candidates = (await Promise.all(receipts.map(ruta=>verifyArticleArchive(base,id,ruta,{withMedia:true})))).flatMap(r=>r.media);
              candidates.push(...bookmarkPostMedia(post));
              const canonical = await recoveredMedia(knowledge,id);
              const local = await recoveredMedia(base,id);
              if (canonical && !local) {
                // A parked packet may predate recovery; transfer verified bytes, not credentials or grants.
                await copyRecoveredMedia(knowledge,base,id,canonical);
                const file=path.join(base,'fuentes',id,'manifest.json');
                const saved=JSON.parse(await fs.readFile(file,'utf8').catch(e=>{if(e.code==='ENOENT')return '{}';throw e}));
                const sha256=digest(await fs.readFile(path.join(base,canonical.receipt)));
                await atomicJson(file,{...saved,x_media_recovery:{receipt:canonical.receipt,sha256}});
              }
              await archiveXMedia(base,id,candidates,atomicJson);
              const media = await recoveredMedia(base,id);
              if (media) ledger.active.team.packet.recoveredMedia = media;
              ledger.active.mediaPrepared = true;
              await checkpoint();
            }
            const workspace = '/home/rakazo/knowledge/guardados-x/equipo/' + assignment.assignment;
            const coordinatorFolder = packetRoot('Kelsier');
            const packet = await teamIO.prepare('Kelsier');
            const media = ledger.active.team.packet.recoveredMedia;
            if (media && coordinatorFolder !== base) await copyRecoveredMedia(base,coordinatorFolder,id,media);
            return teamIO.call('resolve_sources', 'Kelsier', { workspace, recoveredMedia: media ?? packet.recoveredMedia, articleEvidence: packet.articleEvidence, postContext: packet.postContext, pending });
          };
        }
        const outcome = await researchTeam(teamIO, ledger.active.team, assignment);
        text = 'Investigación de ' + outcome.actor + ', supervisada por Tindwyl';
      } catch (error) {
        if (!interrupted && (error.message === 'park_assignment' || error.message === 'other_run_active') && ledger.active.waiting) {
          (ledger.parked ??= {})[id] = ledger.active; ledger.active = null;
          await atomicJson(stateFile,ledger);
          return {parked:true};
        }
        if (!interrupted && error.code === 'FICHA_CONFLICT') {
          (ledger.incidents ??= {})[id] = {assignment:ledger.active, reason:error.message, expected:error.expected, current:error.current};
          await atomicJson(stateFile,ledger);
          return {text:error.message,accepted:false,defer:true};
        }
        if (!interrupted && error.cause && ['documentary_provider_fault', 'provider_insufficient_balance', 'provider_stream_with_balance_failure', 'provider_concurrency_with_balance_failure'].includes(error.message)) {
          // Retain the whole assignment and the native run; never redispatch a failed investigation.
          const reason = {
            provider_stream_with_balance_failure:'La transmisión del modelo principal no terminó; el alternativo devolvió 402 Insufficient Balance',
            provider_concurrency_with_balance_failure:'El modelo principal rechazó la revisión por exceso de concurrencia; el alternativo devolvió 402 Insufficient Balance',
            provider_insufficient_balance:'Saldo insuficiente del proveedor',
          }[error.message] ?? 'Fallo interno del proveedor';
          (ledger.incidents ??= {})[id]={assignment:ledger.active,runId:error.cause,reason:reason+'; se conserva el paquete y no se repite el estudio.'};
          await atomicJson(stateFile,ledger);
          return {text:error.message,accepted:false,defer:true};
        }
        if (interrupted || !['human_intervention_required', 'supervisor_deferred', 'team_review_deferred', 'team_classification_deferred', 'team_delivery_invalid', 'documentary_run_timeout'].includes(error.message)) throw error;
        ledger.active.failure = error.message;
        await atomicJson(stateFile, ledger); // Record why our cancellation is safe to reconcile after restart.
        await cancelOwned();
        await save('deferred-' + assignment.assignment + '.json', { id, runId: ledger.active.runId, reason: error.message });
        return { text: error.message, accepted: false, defer: true };
      }
      const file = await fs.realpath(path.join(knowledge, assignment.result)).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
      if (file) {
        if (!file.startsWith(knowledge + path.sep)) throw Error('Reading result escaped knowledge');
        const raw = await fs.readFile(indexFile, 'utf8'), index = JSON.parse(raw);
        const ficha = await fs.readFile(await fs.realpath(path.join(knowledge, item.ficha)), 'utf8');
        const source = await fs.readFile(file, 'utf8');
        let reading;
        try {
          const post = JSON.parse(await fs.readFile(path.join(knowledge, item.post), 'utf8'));
          reading = readingResult(JSON.parse(source), id, assignment.assignment, ficha, post.author_id, post);
          await verifyImageArchive(knowledge, id, reading.imagenes);
        }
        catch (error) {
          if (error.code && !['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
          await save('invalid-' + assignment.assignment + '.json', { id, runId: ledger.active.runId, error: error.message }); return { text, accepted: false };
        }
        if (item.versionExpediente===1) {
          const ref=ledger.active.team.revision;
          if(index.items[id].ultimaEntrega?.runEntrega!==ref?.runEntrega)throw Error('Revisión superada');
          if(protectedItem){protectedItem.ultimaAceptada=ref;await atomicJson(stateFile,ledger)}
          index.items[id].ultimaAceptada=ref;
        }
        index.items[id].estado = reading.estado;
        if (await fs.readFile(indexFile, 'utf8') !== raw) throw Error('Index changed while accepting result');
        await atomicJson(indexFile, index);
        // Paraphrasing the same source coverage is not new documentary progress.
        ledger.coverage ??= {};
        ledger.coverage[id] = readingFingerprint(reading);
        ledger.continuations ??= {};
        if (reading.estado === 'PARCIAL') {
          const prior = ledger.active.continuation;
          // Rewording an open issue or collecting another URL cannot reset the stall counter.
          gapReduced = !prior || reading.pendiente.length < prior.actions.length;
          ledger.continuations[id] = { owner: reading.equipo?.routing?.specialist ?? ledger.active.team.route.specialist, actions: reading.pendiente, sourceReceipt: assignment.result };
        } else delete ledger.continuations[id];
        await atomicJson(stateFile, ledger);
        if (scope) {
          const {artifact}=await import('./pages.mjs');
          await tenant(()=>artifact(db,owner,actors[ledger.active.team.route.specialist].id,'guardado-'+id+'-ficha.md','text/markdown',Buffer.from(ficha)));
        }
        await save('accepted-' + assignment.assignment + '.json', { ...reading, runId: ledger.active.runId, fichaSha256: digest(ficha) });
        await coverBookmarks();
        await present();
      }
      return { text, accepted: Boolean(file), gapReduced };
    };
    try {
      if(requested){
        if(mode==='formal'){
          if(requested!==config.pilotoEncargo?.id)throw Error('ID no inscrito en piloto');
          await syncPilot();
          const source=Object.values(ledger.encargosKelsier??{}).find(x=>x.id===requested&&x.assignment);
          if(!source||!((ledger.active?.id===requested&&ledger.active.assignment===source.assignment)||ledger.parked?.[requested]?.assignment===source.assignment)){result={reason:source?'pedido_ya_consumido':'sin_pedido_formal',target:requested};return}
        }else{
        const r=JSON.parse(await fs.readFile(path.join(root,'solicitudes',requested+'.json'),'utf8'));
        if(r.bookmarkId!==requested||!/^[-a-f0-9]{36}$/.test(r.receipt)||ledger.incidents?.[requested])throw Error('Invalid request or unresolved incident');
        const item=JSON.parse(await fs.readFile(path.join(knowledge,'indice.json'),'utf8')).items[requested];
        if(!['PENDIENTE','PARCIAL'].includes(item?.estado))return;
        if(!ledger.active && !ledger.parked?.[requested] && ledger.requestReceipts?.[requested]===r.receipt)return;
        if(!ledger.active && !ledger.parked?.[requested] && ledger.deferred.includes(requested)){
          const {reviewedCheckpoint}=await import('./retomar.mjs');
          ledger.active=await tenant(()=>reviewedCheckpoint(db,owner,config,root,requested,r.receipt));
          ledger.deferred=ledger.deferred.filter(x=>x!==requested);
          delete ledger.stalls[requested];delete ledger.deferredInputs?.[requested];
        }
        (ledger.requestReceipts??={})[requested]=r.receipt;
        if(!ledger.active&&!ledger.parked?.[requested]){const a=await openAssignment(requested);ledger.active={id:requested,assignment:a,continuation:ledger.continuations?.[requested]??null,reservedAt:Date.now(),result:'lotes/resultados-supervisor/'+requested+'-'+a+'.json'};ledger.used++;}
        await atomicJson(stateFile,ledger);
        }
        const outcome=await work(requested);
        if(outcome.defer)ledger.deferred=[...new Set([...ledger.deferred,requested])];
        ledger.active=null;await atomicJson(stateFile,ledger);
        result={reason:outcome.parked?'waiting':outcome.defer?'review_deferred':outcome.accepted?'accepted':'not_accepted',target:requested};
        await save('request-result.json',result);return;
      }
      await recover();
      await coverBookmarks();
      if (!ledger.active) await present();
      // A committed run is replayed by nonce after interruption, never inferred twice.
      if (ledger.active) {
        const id = ledger.active.id, resumed = await work(id);
        if (!resumed.parked) {
          ledger.stalls[id] = resumed.accepted && resumed.gapReduced !== false ? 0 : (ledger.stalls[id] ?? 0) + 1;
          if (resumed.defer || ledger.stalls[id] >= config.limits.stalls) ledger.deferred = [...new Set([...ledger.deferred, id])];
          if (resumed.accepted && ledger.active.retryProviderRun) delete ledger.incidents[id];
        }
        ledger.active = null; await atomicJson(stateFile, ledger);
      }
      const remaining = Math.max(0, roundLimit - ledger.used);
      const lastRound = new Map();
      result = await supervise({ stopped: () => interrupted, busy: () => false, snapshot,
        pause: () => new Promise(r => setTimeout(r, 15000)),
        review: async queue => {
          if (!scope && !config.trial && config.studyRequests === true) {
            const {requestedCandidates} = await import('./solicitudes.mjs');
            const requests = await requestedCandidates(root,queue.pending);
            if (requests.length) return JSON.stringify({action:'continue',target_id:nextObjective(requests,ledger.stalls,lastRound),reason:'Explicit request for an eligible study'});
          }
          const articles = queue.pending.filter(x => nativeArticles.has(x.id));
          return JSON.stringify({ action: 'continue', target_id: nextObjective(articles.length ? articles : queue.pending, ledger.stalls, lastRound), reason: 'Native X articles first; untouched objectives before retries' });
        },
        work,
        record: async r => {
          lastRound.set(r.target_id, r.round);
          ledger.stalls = r.stalls; ledger.deferred = r.deferred; ledger.active = null;
          ledger.deferredInputs = Object.fromEntries(r.deferred.map(id => [id, inputs[id]]));
          await atomicJson(stateFile, ledger); await save('round-' + ledger.used + '.json', r);
          console.log(JSON.stringify({ round: ledger.used, target: r.target_id, advanced: r.advanced, remaining: r.remaining }));
        },
      }, { ...config.limits, rounds: remaining, stallsById: ledger.stalls, deferred: ledger.deferred });
      await atomicJson(stateFile, ledger);
      if (scope && ['complete','blocked_only','no_progress'].includes(result.reason)) result.reason='recovery_scope_finished';
      result.attempts = ledger.used;
    } finally { await cancelOwned(); }
  } catch (error) {
    result = { reason: 'stopped', error: error.message };
    process.exitCode = 1;
  } finally {
    clearInterval(noticeTimer);
    await pendingNotice;
    if (notify) await notify(result ?? { reason: 'startup_failure' });
    await save('result.json', result ?? { reason: 'startup_failure' });
    if(!requested) await fs.writeFile(path.join(root, 'latest.json'), JSON.stringify({ session, ...result }, null, 2) + '\n', { mode: 0o600 });
    await db.$disconnect(); await pool.end();
    process.removeListener('SIGTERM', interrupt);
    process.removeListener('SIGINT', interrupt);
    await fs.rmdir(path.join(root, 'lock'));
  }
  console.log(JSON.stringify({ session, ...result }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2],process.argv[3],process.argv[4]).catch(e => { console.error(e.message); process.exitCode = 1; });
}
