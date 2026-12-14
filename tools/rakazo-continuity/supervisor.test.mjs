import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { verifyFichaBaseline, bookmarkPostMedia, readDeliveryFicha, watchBaseline, inRecoveryScope, deliveryFeedback, verifyNativeMediaClaim, verifyNativeArticleReading, runnableBookmarks, waitForHumanInput, continuousState, reconsiderDeferred, readingResult, readingFingerprint, verifyImageArchive, nativeRunFailure, nextObjective, decision, fingerprint, matchesBookmark, novelties, supervise, bookmarkArticles, articleTextParts, recoveredMedia, copyRecoveredMedia, relatedXPosts, bookmarkContextParts, archiveXArticle, verifyArticleArchive, archiveXMedia, fetchXMedia } from './supervisor.mjs';

test('solo admite originales con el mismo identificador y texto, sin aceptar resúmenes ni JSON corrupto', () => {
  const post = {id:'2111111111111111111', text:'Texto íntegro'};
  assert.equal(matchesBookmark(JSON.stringify({...post, includes:{}}), post), true);
  for (const raw of ['{', 'null', '{"id":"otro","text":"Texto íntegro"}',
    JSON.stringify({id:post.id, texto_post:post.text}), JSON.stringify({...post, text:'Texto'})]) {
    assert.equal(matchesBookmark(raw, post), false);
  }
});

test('un conflicto de ficha identifica ambas versiones sin reabrirse por otro cambio', () => {
  verifyFichaBaseline('base','base');
  assert.throws(()=>verifyFichaBaseline('base','posterior'),{code:'FICHA_CONFLICT',expected:'base',current:'posterior'});
  const ledger={deferred:['a'],deferredInputs:{a:'base'},incidents:{a:{reason:'Ficha changed during specialist assignment'}}};
  reconsiderDeferred(ledger,{a:'posterior'});
  assert.deepEqual(ledger.deferred,['a']);
});

test('post media recovery includes quoted photos but not unrelated expansions', () => {
  const quoted = {id:'12345678901',attachments:{media_keys:['3_12345678901']}};
  const post = {id:'12345678902',referenced_tweets:[{id:quoted.id,type:'quoted'}],attachments:{media_keys:['3_12345678902']}};
  const includes = {tweets:[quoted],media:['3_12345678901','3_12345678902','3_12345678903'].map(media_key=>({media_key}))};
  assert.deepEqual(bookmarkPostMedia(post,includes),includes.media.slice(0,2));
  assert.deepEqual(bookmarkPostMedia({...post,includes}),includes.media.slice(0,2));
});

test('an opted-in verdict is appended without changing either workspace file', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(),'documentary-verdict-'));
  const ficha = path.join(base,'ficha.md'), dictamen = path.join(base,'dictamen.md');
  try {
    const prior = 'Estado actual: PENDIENTE\nHistorial';
    await fs.writeFile(ficha, prior);
    await assert.rejects(readDeliveryFicha(base,{dictamen_separado:true}), {code:'ENOENT'});
    await fs.writeFile(dictamen,'Estado actual: COMPLETA\nConclusión: estudio terminado.\n');
    assert.equal(await readDeliveryFicha(base,{}),prior);
    assert.equal(await readDeliveryFicha(base,{dictamen_separado:true}),prior+'\n\nEstado actual: COMPLETA\nConclusión: estudio terminado.\n');
    assert.equal(await fs.readFile(ficha,'utf8'),prior);
    await fs.unlink(dictamen);
    await fs.symlink(ficha,dictamen);
    await assert.rejects(readDeliveryFicha(base,{dictamen_separado:true}),/Invalid separate documentary verdict/);
  } finally { await fs.rm(base,{recursive:true,force:true}); }
});

test('hands over only verified recovered media in the current bookmark packet', async () => {
  const packet = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'documentary-handoff-')));
  const id = '123', prefix = 'fuentes/123/', receipt = prefix + 'media.json';
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const archive = async (ruta = prefix + 'clip.mp4', post = id) => {
    const body = JSON.stringify({post, files:[{ruta, type:'video', sha256:sha('clip')}], missing:[]});
    await fs.writeFile(path.join(packet, receipt), body);
    await fs.writeFile(path.join(packet, prefix, 'manifest.json'), JSON.stringify({x_media_recovery:{receipt, sha256:sha(body)}}));
  };
  try {
    assert.equal(await recoveredMedia(packet, id), null);
    await fs.mkdir(path.join(packet, prefix), {recursive:true});
    await fs.writeFile(path.join(packet, prefix, 'clip.mp4'), 'clip');
    await archive();
    const media = await recoveredMedia(packet, id);
    assert.deepEqual(media, {receipt, files:[{ruta:prefix+'clip.mp4', type:'video'}]});
    const parked = path.join(packet, 'parked');
    await copyRecoveredMedia(packet, parked, id, media);
    await copyRecoveredMedia(packet, parked, id, media);
    assert.equal(await fs.readFile(path.join(parked, prefix, 'clip.mp4'), 'utf8'), 'clip');
    await fs.writeFile(path.join(parked, prefix, 'clip.mp4'), 'local edit');
    await assert.rejects(copyRecoveredMedia(packet, parked, id, media), {code:'EEXIST'});
    assert.equal(await fs.readFile(path.join(parked, prefix, 'clip.mp4'), 'utf8'), 'local edit');
    await archive(prefix+'../clip.mp4');
    await assert.rejects(recoveredMedia(packet, id), /Invalid recovered evidence path/);
    await archive(prefix+'clip.mp4', '456');
    await assert.rejects(recoveredMedia(packet, id), /Invalid recovered evidence receipt/);
    await archive();
    await fs.writeFile(path.join(packet, prefix, 'clip.mp4'), 'different');
    await assert.rejects(recoveredMedia(packet, id), /Recovered evidence mismatch/);
  } finally { await fs.rm(packet, {recursive:true, force:true}); }
});

test('does not accept no_aplica for a complete Article with known media', () => {
  const archives = [{media:[{type:'photo'}]}];
  const reading = {estado:'COMPLETA', imagenes:{estado:'no_aplica'}};
  assert.throws(() => verifyNativeMediaClaim(archives, reading), /Native article media not evaluated/);
  assert.throws(() => verifyNativeMediaClaim([{media:[{media_key:'3_2114385864600031232'}]}], reading), /Native article media not evaluated/);
  assert.doesNotThrow(() => verifyNativeMediaClaim([{media:[]}], reading));
  assert.doesNotThrow(() => verifyNativeMediaClaim(archives, {...reading, estado:'PARCIAL'}));
});

test('a complete reading requires the verified archive of every detected Article', () => {
  const post = {id:'2111111111111111111', entities:{urls:[{expanded_url:'https://x.com/i/article/2122222222222222222'},{expanded_url:'https://x.com/i/article/2133333333333333333'}]}};
  const fuentes = post.entities.urls.map(({expanded_url:url}, i)=>({url, cobertura:'completa', recibo_articulo:'r'+i}));
  const reading = {estado:'COMPLETA', imagenes:{estado:'no_aplica'}, fuentes};
  const archives = fuentes.map(({url, recibo_articulo:ruta})=>[ruta,{url,media:[]}]);
  for (const missing of [[], archives.slice(0,1)]) assert.throws(()=>verifyNativeArticleReading(post,missing,reading), /Missing verified native X article receipt/);
  assert.throws(()=>verifyNativeArticleReading(post,archives,{...reading,fuentes:[fuentes[0],{...fuentes[1],recibo_articulo:'r0'}]}), /Missing verified native X article receipt/);
  assert.doesNotThrow(()=>verifyNativeArticleReading(post,archives,reading));
  assert.doesNotThrow(()=>verifyNativeArticleReading(post,[],{...reading,estado:'PARCIAL'}));
});

test('identifies own and directly quoted native X articles and preserves each article body', () => {
  const id = '1111111111111111111', quoted = '2222222222222222222', article = '3333333333333333333', ignored = '4444444444444444444';
  const body = 'a'.repeat(2799) + '🚀fin\n';
  const post = { id, article: { plain_text: body }, referenced_tweets: [{ type: 'quoted', id: quoted }], includes: { posts: [
    { id: quoted, article_title: { url: 'https://x.com/i/article/' + article }, article: { preview_text: 'solo la vista previa' } },
    { id: ignored, article: { plain_text: 'fuera de este guardado' } },
  ] } };
  assert.deepEqual(bookmarkArticles(post), [
    { key: id, id: null, postId: id, text: body }, { key: article, id: article, postId: quoted, text: null },
  ]);
  assert.deepEqual(articleTextParts(body), ['a'.repeat(2799) + '🚀', 'fin\n']);
  assert.equal(articleTextParts(body).join(''), body);
});

test('exposes the complete post text and known quotes in bounded files without repeating the article', () => {
  const quoted='2222222222222222222', missing='3333333333333333333', long='🚀'.repeat(3100);
  const parts=bookmarkContextParts({id:'1111111111111111111',text:'abridged',note_tweet:{text:long},referenced_posts:[{id:quoted,type:'quoted'},{id:missing,type:'retweeted'}],includes:{posts:[{id:quoted,author_id:'author',text:'quote',article:{plain_text:'separate article'}}]}});
  assert.ok(parts.length>1 && parts.every(part=>[...part].length<=2800));
  const context=JSON.parse(parts.join(''));
  assert.equal(context.posts[0].text,long);
  assert.deepEqual(context.posts[1],{id:quoted,author_id:'author',text:'quote'});
  assert.deepEqual(context.missing,[missing]);
});
test('archives a nested quotation with code blocks that plain_text omits and preserves old receipts', async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'article-components-')));
  const id='1111111111111111111', quoted='2222222222222222222', cited='3333333333333333333', article='4444444444444444444', missing='5555555555555555555';
  const ref = (id, type = 'quoted') => ({id,type});
  const post = {id,referenced_tweets:[ref(quoted,'retweeted'),ref(missing)]};
  const includes = {tweets:[{id:quoted,referenced_tweets:[ref(cited)]},{id:cited,article_title:{url:`https://x.com/i/article/${article}`},article:{plain_text:'Title 1\n\nEnd.',entities:{code:[{content:'A missing body'}]},cover_media:'3_one',media_entities:['3_two']},referenced_tweets:[ref(id)]}],media:[{media_key:'3_one',type:'photo'}]};
  try {
    assert.deepEqual(relatedXPosts(post,includes).missing,[missing]);
    const [a] = bookmarkArticles(post,includes);
    assert.equal(a.postId,cited);
    const receipt = await archiveXArticle(base,post,includes,a,'x-effect-1');
    assert.deepEqual(await archiveXArticle(base,post,includes,a,'x-effect-1'),receipt);
    const updated = await archiveXArticle(base,post,{...includes,media:[...includes.media,{media_key:'3_two',type:'photo'}]},a,'x-effect-2');
    assert.notEqual(updated.ruta,receipt.ruta);
    const first=await verifyArticleArchive(base,id,receipt.ruta);
    const stored=await Promise.all(first.components.map(x=>fs.readFile(path.join(base,x.ruta),'utf8')));
    const components = JSON.parse(stored.join(''));
    assert.deepEqual(components,{entities:{code:[{content:'A missing body'}]},media:[{media_key:'3_one',type:'photo'},{media_key:'3_two'}]});
    assert.deepEqual((await verifyArticleArchive(base,id,receipt.ruta,{withMedia:true})).media,components.media);
    assert.equal(await fs.readFile(path.join(base,first.parts[0].ruta),'utf8'),'Title 1\n\nEnd.');
    await fs.writeFile(path.join(base,first.parts[0].ruta),'corrupted');
    await assert.rejects(verifyArticleArchive(base,id,receipt.ruta),/Article evidence part mismatch/);
    await assert.rejects(archiveXArticle(base,post,includes,a,'x-effect-1'),/Conflicting article archive/);
  } finally { await fs.rm(base,{recursive:true,force:true}); }
});

test('archives allowlisted X media once and records unavailable variants without fetching them', async () => {
  const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'x-media-receipt-')));
  const id='1111111111111111111', photo={media_key:'3_2222222222222222222',type:'photo',url:'https://pbs.twimg.com/media/image.jpg'}, unavailable={media_key:'13_3333333333333333333',type:'video',preview_image_url:'https://pbs.twimg.com/media/preview.jpg'};
  let requests=0;
  const fetcher=async (url,options)=>{requests++;assert.equal(url,photo.url);assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');return new Response(new Uint8Array([255,216,255,1,2,3,4,5]));};
  const write=(p,v)=>fs.writeFile(p,JSON.stringify(v));
  try {
    assert.equal(await fetchXMedia({...photo,url:'https://pbs.twimg.com.example.com/media/image.jpg'},fetcher),null);
    await archiveXMedia(base,id,[photo,unavailable],write,fetcher);
    const result=await recoveredMedia(base,id), data=JSON.parse(await fs.readFile(path.join(base,result.receipt),'utf8'));
    assert.equal(data.files[0].media_key,photo.media_key);
    assert.equal(data.missing[0].media_key,unavailable.media_key);
    await archiveXMedia(base,id,[photo,unavailable],write,fetcher);
    assert.equal(requests,1);
  } finally {await fs.rm(base,{recursive:true,force:true});}
});

test('rejects complete documentary delivery when it only studied the post, not its native Article', () => {
  const id = '1111111111111111111', article = '2222222222222222222', articleUrl = 'https://x.com/i/article/' + article;
  const post = { id, article_title: { url: articleUrl } };
  const url = 'https://x.com/i/status/' + id, cobertura = 'completa', evidencia = 'Resumen documentado de lo leído.';
  const value = { id, assignment: 'nonce', estado: 'COMPLETA', motivo: 'Dictamen suficientemente detallado para la prueba.', pendiente: [],
    fuentes: [{ url, cobertura, evidencia }], original: { tipo: 'post', url, cobertura }, imagenes: { estado: 'no_aplica', archivos: [] } };
  assert.throws(() => readingResult(value, id, 'nonce', 'Estado actual: COMPLETA', undefined, post), /Missing complete native X article coverage/);
  assert.throws(() => readingResult(value, id, 'nonce', 'Estado actual: COMPLETA', undefined, { id, article_title: { title: 'Solo título' } }), /Missing complete native X article coverage/);
  value.fuentes.push({ url: articleUrl, cobertura, evidencia });
  assert.equal(readingResult(value, id, 'nonce', 'Estado actual: COMPLETA', undefined, post), value);
});

const limits = { rounds: 6, stalls: 2 };
test('una entrega desde archivo tiene su propio reloj; no dispara un watch por la edad del dossier',()=>{
  const now=7200000, run=new Date(now-1000), reserved=0;
  assert.equal(now-watchBaseline(true,run,reserved),1000);
  assert.equal(watchBaseline(false,run,reserved),reserved);
});
function fixture(count = 3) {
  let completed = 0, calls = 0, clock = 0;
  const ids = Array.from({ length: count }, (_, i) => String(i + 1));
  const io = {
    now: () => clock, busy: async () => false,
    snapshot: async () => ({ pending: ids.slice(completed).map(id => ({ id })), blocked: 0,
      fingerprints: Object.fromEntries(ids.map((id, i) => [id, i < completed ? 'done' : 'todo'])) }),
    review: async s => JSON.stringify({ action: 'continue', target_id: s.pending[0].id, reason: 'Next pending item' }),
    work: async () => { calls++; completed++; return 'Finished'; }, record: async () => {},
  };
  return { io, calls: () => calls, setClock: x => { clock = x; } };
}
test('delivery repair identifies missing evidence or file without reflecting arbitrary text',()=>{
  assert.match(deliveryFeedback(Error('Original content or essential images remain incomplete')), /PARCIAL/);
  assert.match(deliveryFeedback({code:'ENOENT',path:'/workspace/resultado.json',message:'missing'}), /Falta resultado.json/);
  assert.doesNotMatch(deliveryFeedback(Error('untrusted snippet')), /untrusted snippet/);
});
test('three distinct items finish without operator continuation', async () => {
  const f = fixture();
  assert.deepEqual(await supervise(f.io, limits), { reason: 'complete', rounds: 3 });
  assert.equal(f.calls(), 3);
});
test('approval parks a ficha, completes independent work, then resumes the original turn without a stall', async()=>{
  const f=fixture(),pending=new Set(['a','b']),parked={},events=[],live=new Set(['r1']);
  f.io.snapshot=async()=>{const rows=[...pending].map(id=>({id}));return {pending:rows,ready:runnableBookmarks(rows,parked,new Set(),live,'coordinator').map(x=>x.id),blocked:0,fingerprints:{}};};
  f.io.work=async id=>{events.push(id);if(id==='a'&&!parked.a){parked.a={waiting:{runId:'r1',botId:'specialist'}};return {parked:true};}pending.delete(id);return {accepted:true,text:'accepted'};};
  f.io.pause=async()=>{events.push('wait');live.clear();};
  const result=await supervise(f.io,{rounds:2,stalls:2});assert.deepEqual(events,['a','b','wait','a']);assert.deepEqual(result,{reason:'complete',rounds:2});
  const team=['Marsh','Dockson','Sazed'], rows=Array.from({length:15},(_,i)=>({id:String(i)}));
  const held=Object.fromEntries(rows.map(({id},i)=>[id,{waiting:{botId:team[i%3]}}]));
  const busy=new Set(),liveRuns=new Set(),running=new Map(),finished=[];
  for(let batch=0;batch<5;batch++){
    for(let lane=0;lane<3;lane++){
      const [next]=runnableBookmarks(rows.filter(x=>!finished.includes(x.id)),held,busy,liveRuns,'Kelsier');
      const w=held[next.id].waiting;assert.equal(busy.has(w.botId),false);busy.add(w.botId);liveRuns.add(next.id);running.set(next.id,w.botId);w.runId=next.id;w.checkAt=Date.now()+60000;
    }
    assert.equal(busy.size,3);assert.deepEqual(runnableBookmarks(rows.filter(x=>!finished.includes(x.id)),held,busy,liveRuns,'Kelsier'),[]);
    for(const [id,bot] of running){finished.push(id);busy.delete(bot);liveRuns.delete(id);}running.clear();
  }
  assert.equal(new Set(finished).size,15);
  const queued=[{id:'a'},{id:'b'}];assert.deepEqual(runnableBookmarks(queued,{a:{waiting:{botId:'specialist'}}},new Set(['specialist']),new Set(),'coordinator'),[{id:'b'}]);
});
test('drains the native Café publication before reporting the final research round complete', async () => {
  const f=fixture(1); let done=false, publishing=false, pauses=0;
  f.io.snapshot=async()=>({pending:done?[]:[{id:'1'}],fingerprints:{},blocked:0,publishing});
  f.io.work=async()=>{done=true;publishing=true;return {text:'Accepted',gapReduced:true};};
  f.io.pause=async()=>{pauses++;publishing=false;};
  assert.deepEqual(await supervise(f.io,limits),{reason:'complete',rounds:1});
  assert.equal(pauses,1);
});
test('unchanged objectives are deferred individually, not the whole queue', async () => {
  const f = fixture(); let work = 0;
  f.io.work = async () => { work++; return 'Checkpoint only'; };
  const result = await supervise(f.io, limits);
  assert.equal(result.reason, 'no_progress'); assert.equal(work, 6);
  assert.deepEqual(result.deferred, ['1', '2', '3']);
});
test('new evidence received during work reopens a deferred item before recording the round', async () => {
  const f = fixture(2), done = new Set(), records = [];
  f.io.snapshot = async () => ({pending:['1','2'].filter(id=>!done.has(id)).map(id=>({id})),blocked:0,fingerprints:{},deferred:done.size ? [] : ['2']});
  f.io.work = async id => { done.add(id); return {text:'Accepted'}; };
  f.io.record = async r => records.push(r);
  assert.deepEqual(await supervise(f.io,{...limits,deferred:['2'],stallsById:{'2':2}}), {reason:'complete',rounds:2});
  assert.deepEqual(records.map(r=>r.target_id),['1','2']);
  assert.deepEqual(records[0].deferred,[]);
  assert.equal(records[0].stalls['2'],undefined);
});
test('incident recovery selects only the reviewed packet and a terminal incident cannot requeue on changed input',()=>{
 const scope={assignments:{one:'packet'}},a={id:'one',assignment:'packet',team:{route:{specialist:'Dockson'}}};assert.ok(inRecoveryScope(scope,a));
 for(const r of [null,{...a,id:'other'},{...a,assignment:'new'},{...a,team:{route:{specialist:'Marsh'}}}])assert.equal(inRecoveryScope(scope,r),false);
 const s={deferred:['one','other'],incidents:{one:{runId:'terminal'}},deferredInputs:{one:'then',other:'then'},stalls:{one:1,other:1}};reconsiderDeferred(s,{one:'now',other:'now'});assert.deepEqual(s.deferred,['one']);assert.equal(s.incidents.one.runId,'terminal');
});
test('a native input request stays open until Rakazo resumes or cancels that same run', async () => {
  for (const status of ['running', 'completed', 'cancelled', 'failed']) {
    const events = [], states = [{status:'waiting_input'}, {status}];
    const result = await waitForHumanInput({status:'waiting_input'}, {read:async()=>states.shift(), stopped:()=>false, pause:async()=>events.push('pause'), notify:async()=>events.push('notify')});
    assert.equal(result.status,status); assert.deepEqual(events,['notify','pause','pause']);
  }
  let stopped = false;
  await assert.rejects(waitForHumanInput({status:'waiting_input'}, {read:()=>assert.fail('unexpected read'), stopped:()=>stopped, pause:async()=>{stopped=true;}, notify:async()=>{}}), /interrupted/);
});
test('native work timeouts are distinguished from provider or unclassified failures', () => {
  assert.equal(nativeRunFailure({status:'failed',error:'The operation was aborted due to timeout'}),'documentary_run_timeout');
  assert.equal(nativeRunFailure({status:'failed',error:'invalidated oauth token'}),'provider_oauth_reauthorization_required');
  const balance = '402: {"message":"Insufficient Balance (request_id: example)","type":"insufficient_balance_error","param":null,"code":"insufficient_balance_error"}';
  assert.equal(nativeRunFailure({status:'failed',error:balance}),'provider_insufficient_balance');
  const envelope = {modelFallbackVersion:1, primaryError:'Model stream idle timeout', backups:[{status:'failed',reason:balance}]};
  const classify = (error,status='failed') => nativeRunFailure({status,error:JSON.stringify(error)});
  assert.equal(classify(envelope),'provider_stream_with_balance_failure');
  assert.equal(classify({...envelope,primaryError:'Stream ended without finish_reason'}),'provider_stream_with_balance_failure');
  const saturated = {...envelope,primaryError:'authentication failed (status=503): {"error":"Too many concurrent requests"}'};
  assert.equal(classify(saturated),'provider_concurrency_with_balance_failure');
  assert.equal(classify(saturated,'cancelled'),'Run cancelled');
  assert.equal(classify({...saturated,primaryError:'authentication failed (status=503): {"error":"Unknown"}'}),'Run failed');
  assert.equal(classify({...saturated,backups:[{status:'failed',reason:'invalidated oauth token'}]}),'provider_oauth_reauthorization_required');
  assert.equal(classify(envelope,'cancelled'),'Run cancelled');
  assert.equal(classify({...envelope,backups:[]}),'Run failed');
  assert.equal(classify({...envelope,backups:[...envelope.backups,{status:'failed',reason:'unknown'}]}),'Run failed');
  assert.equal(classify({...envelope,primaryError:'invalidated oauth token'}),'provider_oauth_reauthorization_required');
  assert.equal(nativeRunFailure({status:'failed',error:'402: {"message":"Payment Required"}'}),'Run failed');
  assert.equal(nativeRunFailure({status:'failed',error:'402: invalid JSON'}),'Run failed');
  assert.equal(nativeRunFailure({status:'cancelled',error:balance}),'Run cancelled');
  assert.equal(nativeRunFailure({status:'failed',error:'unknown'}),'Run failed');
});
test('a cancelled or unsupported request defers only that objective and other readings continue', async () => {
  const f = fixture(), done = new Set(), selected = [], records = [];
  f.io.snapshot = async () => ({ pending: ['1','2','3'].filter(id => !done.has(id)).map(id => ({id})), blocked: 0, fingerprints: Object.fromEntries(['1','2','3'].map(id => [id, done.has(id) ? 'done' : 'todo'])) });
  f.io.work = async id => { selected.push(id); if (id === '1') return {text:'human_intervention_required',accepted:false,defer:true}; done.add(id); return {text:'Read and saved',accepted:true}; };
  f.io.record = async r => records.push(r);
  assert.equal((await supervise(f.io, limits)).reason,'no_progress');
  assert.deepEqual(selected,['1','2','3']); assert.deepEqual(records.at(-1).deferred,['1']); assert.equal(records[0].advanced,false);
});
test('another source does not reset stalls when the documentary gap persists',async()=>{
 const f=fixture(1);let n=0;f.io.snapshot=async()=>({pending:[{id:'1'}],blocked:0,fingerprints:{1:String(n++)}});
 f.io.work=async()=>({accepted:true,gapReduced:false,text:'Same gap'});assert.equal((await supervise(f.io,limits)).rounds,2);
});
test('invalid output cannot count cosmetic ficha changes as accepted progress', async () => {
  const f = fixture(1); let changed = 0, attempts = 0;
  f.io.snapshot = async () => ({pending:[{id:'1'}],blocked:0,fingerprints:{'1':String(changed++)}});
  f.io.work = async () => { attempts++; return {text:'Invalid result',accepted:false}; };
  assert.equal((await supervise(f.io,limits)).reason,'no_progress'); assert.equal(attempts,2);
});
test('round budget cannot be increased by the reviewer', async () => {
  const f = fixture(8); assert.equal((await supervise(f.io, { ...limits, rounds: 2 })).reason, 'round_limit'); assert.equal(f.calls(), 2);
});
test('explicit stop is checked again after reviewing', async () => {
  const f = fixture(); const review = f.io.review; let stopped = false;
  f.io.stopped = () => stopped;
  f.io.review = async s => { stopped = true; return review(s); };
  assert.equal((await supervise(f.io, limits)).reason, 'interrupted'); assert.equal(f.calls(), 0);
});
test('active user work prevents dispatch', async () => {
  const f = fixture(); f.io.busy = async () => true;
  assert.equal((await supervise(f.io, limits)).reason, 'other_run_active'); assert.equal(f.calls(), 0);
});
test('blocked-only queue is not reported as complete', async () => {
  const f = fixture(0); f.io.snapshot = async () => ({ pending: [], blocked: 1 });
  assert.equal((await supervise(f.io, limits)).reason, 'blocked_only');
});
test('reviewer cannot inject a new task or run arbitrary instructions', async () => {
  assert.throws(() => decision('{"action":"continue","target_id":"new","reason":"go"}', ['known']));
  assert.throws(() => decision('{"action":"shell","reason":"go"}', []));
  assert.throws(() => decision('not JSON', []));
  assert.equal(decision('```json\n{"action":"stop","reason":"blocked"}\n```', []).action, 'stop');
});
test('timestamp-only changes do not count as progress', () => {
  assert.equal(fingerprint('PARCIAL', 'Updated 2026-11-09T10:00:00Z'), fingerprint('PARCIAL', 'Updated 2026-11-09T11:00:00Z'));
  assert.notEqual(fingerprint('PARCIAL', 'offset 4000'), fingerprint('PARCIAL', 'offset 8000'));
});
test('busy discovery is awaited without duplicate dispatch', async () => {
  const f = fixture(1); let busy = true;
  f.io.busy = async () => busy; f.io.pause = async () => { busy = false; };
  assert.equal((await supervise(f.io, limits)).reason, 'complete'); assert.equal(f.calls(), 1);
});
test('waiting for another run remains explicitly interruptible without a deadline', async () => {
  const f = fixture(); let stopped = false;
  f.io.stopped = () => stopped; f.io.busy = async () => true; f.io.pause = async () => { stopped = true; };
  assert.equal((await supervise(f.io, limits)).reason, 'interrupted'); assert.equal(f.calls(), 0);
});
test('bookmark recovery admits only the prefix before a known frontier', () => {
  const response = ids => ({content:[{text:JSON.stringify({successful:true,data:{data:ids.map(id=>({id,text:'post'})),includes:{users:[]}}})}]});
  const known = '2111111111111111111', a = '2111111111111111112', b = '2111111111111111113';
  assert.deepEqual(novelties([response([b,a,known,'2111111111111111110'])],[known]).map(x=>x.post.id),[b,a]);
  assert.deepEqual(novelties([response([known,a])],[known]),[]);
  assert.deepEqual(novelties([response([])],[known]),[]);
  assert.deepEqual(novelties([response([b]),response([a,known])],[known]).map(x=>x.post.id),[b,a]);
  assert.throws(()=>novelties([response([a])],[known]),/frontier unavailable/);
  assert.throws(()=>novelties([response([a,a,known])],[known]),/Repeated bookmark/);
  assert.throws(()=>novelties([response(['..\/invalid',known])],[known]),/Invalid bookmark/);
  assert.throws(()=>novelties([{isError:true}],[known]),/failed/);
  assert.throws(()=>novelties([{content:[{text:'truncated JSON'}]}],[known]));
});
test('reviewer receives only queue metadata, never source text or worker output', async () => {
  const f = fixture(), snapshot = f.io.snapshot, review = f.io.review;
  f.io.snapshot = async () => { const s = await snapshot(); s.pending = s.pending.map(x => ({ ...x, title: 'Untrusted title', evidence: 'Untrusted source text' })); return s; };
  f.io.review = async (queue, previous) => {
    assert.equal('fingerprints' in queue, false);
    for (const item of queue.pending) { assert.equal('title' in item, false); assert.equal('evidence' in item, false); }
    if (previous) assert.equal('worker' in previous, false);
    return review(queue);
  };
  assert.equal((await supervise(f.io, limits)).reason, 'complete');
});
test('human intervention propagates instead of auto-approving or retrying', async () => {
  const f = fixture(); f.io.work = async () => { throw Error('human_intervention_required'); };
  await assert.rejects(supervise(f.io, limits), /human_intervention_required/);
});
test('continuous checkpoint drops daily limits but preserves active phases, receipts and counters', () => {
  const old={day:'2026-11-10',deadline:1,roundLimit:1,used:71,active:{id:'known',team:{researched:true},deliveries:{phase:{runId:'native',completed:true}}},stalls:{old:2},deferred:['old'],coverage:{old:'hash'},modelCalls:['phase']};
  const next=continuousState(old);
  assert.deepEqual(next,{used:71,active:old.active,stalls:old.stalls,deferred:old.deferred,coverage:old.coverage,modelCalls:old.modelCalls,version:1});
  assert.deepEqual(continuousState(JSON.parse(JSON.stringify(next))),next);
  for(const used of [null,-1,NaN,Infinity])assert.throws(()=>continuousState({used}),/Invalid/);
});
test('more than seventy objectives survive elapsed days and Madrid DST changes', async t => {
  for(const start of ['2026-03-28T23:00:00Z','2026-10-24T22:00:00Z','2026-11-10T22:50:00Z']){
    let clock=Date.parse(start); t.mock.method(Date,'now',()=>clock);
    const f=fixture(75), work=f.io.work;
    f.io.work=async()=>{clock+=12*3600000;return work();};
    assert.equal((await supervise(f.io,{rounds:null,stalls:2})).reason,'complete');
    assert.equal(f.calls(),75);
    t.mock.restoreAll();
  }
});
test('deferred objectives reopen only when their archived inputs change', () => {
  const ledger=continuousState({deferred:['a','b'],stalls:{a:2,b:2},coverage:{a:'coverage'},deferredInputs:{a:'old',b:'same'}});
  reconsiderDeferred(ledger,{a:'new',b:'same'});
  assert.deepEqual(ledger.deferred,['b']);assert.equal(ledger.stalls.a,undefined);assert.equal(ledger.coverage.a,undefined);
  reconsiderDeferred(ledger,{a:'new',b:'same'});assert.deepEqual(ledger.deferred,['b']);
});
test('persisted budget and per-objective deferrals survive a new process', async () => {
  const f = fixture(3); f.io.review = async queue => { assert.equal(queue.pending[0].id, '2'); return JSON.stringify({action:'continue',target_id:'2',reason:'Remaining'}); };
  f.io.work = async () => 'No changes';
  const r = await supervise(f.io, {...limits,rounds:1,deferred:['1'],stallsById:{'2':1}});
  assert.equal(r.reason,'round_limit');
  const empty = fixture(); assert.equal((await supervise(empty.io,{...limits,rounds:0})).reason,'round_limit'); assert.equal(empty.calls(),0);
});
test('untouched objectives precede retries without losing original priority order', () => {
  const pending=[{id:'new-1'},{id:'new-2'},{id:'old'}];
  assert.equal(nextObjective(pending,{}),'new-1');
  assert.equal(nextObjective(pending,{'new-1':0}),'new-2');
  assert.equal(nextObjective(pending,{'new-1':0,'new-2':1}),'old');
  assert.equal(nextObjective(pending,{'new-1':0,'new-2':1,old:0}),'new-1');
  assert.equal(nextObjective(pending,{'new-1':0,'new-2':1,old:0},new Map([['new-1',3],['new-2',2],['old',1]])),'old');
});
test('paraphrasing evidence does not reset the stall counter', () => {
  const a={estado:'PARCIAL',fuentes:[{url:'https://example.org/paper',cobertura:'parcial',evidencia:'Original wording'}]};
  const b={...a,motivo:'Another summary',fuentes:[{...a.fuentes[0],evidencia:'Rephrased without reading anything new'}]};
  assert.equal(readingFingerprint(a),readingFingerprint(b));
  assert.notEqual(readingFingerprint(a),readingFingerprint({...a,fuentes:[{...a.fuentes[0],cobertura:'completa'}]}));
  assert.notEqual(readingFingerprint(a),readingFingerprint({...a,estado:'BLOQUEADA'}));
});
test('completion needs matching identity, saved state, source coverage and no unresolved work', () => {
  const good = {id:'known',assignment:'nonce',estado:'COMPLETA',motivo:'A sufficiently explained documentary conclusion with limits.',pendiente:[],fuentes:[{url:'https://example.org',cobertura:'completa',evidencia:'The actual source supports this precise documented conclusion.'}],original:{tipo:'articulo',url:'https://example.org',cobertura:'completa'},imagenes:{estado:'no_aplica',archivos:[]}};
  assert.equal(readingResult(good,'known','nonce','Estado actual: COMPLETA').estado,'COMPLETA');
  assert.throws(()=>readingResult(good,'other','nonce','Estado actual: COMPLETA'));
  assert.throws(()=>readingResult(good,'known','other','Estado actual: COMPLETA'));
  assert.throws(()=>readingResult(good,'known','nonce','Estado actual: PARCIAL'));
  assert.throws(()=>readingResult({...good,pendiente:['Missing body']},'known','nonce','Estado actual: COMPLETA'));
  assert.throws(()=>readingResult({...good,fuentes:[{...good.fuentes[0],cobertura:'parcial'}]},'known','nonce','Estado actual: COMPLETA'));
  assert.throws(()=>readingResult({...good,fuentes:[]},'known','nonce','Estado actual: COMPLETA'));
  assert.equal(readingResult({...good,estado:'BLOQUEADA',pendiente:['Source body inaccessible']},'known','nonce','Estado actual: BLOQUEADA').estado,'BLOQUEADA');
  assert.throws(()=>readingResult({...good,original:undefined},'known','nonce','Estado actual: COMPLETA'),/original/);
  assert.throws(()=>readingResult({...good,original:{...good.original,cobertura:'parcial'}},'known','nonce','Estado actual: COMPLETA'),/Original content/);
  assert.throws(()=>readingResult({...good,imagenes:{estado:'faltan',archivos:[]}},'known','nonce','Estado actual: COMPLETA'),/essential images/);
  assert.throws(()=>readingResult({...good,imagenes:{estado:'archivadas',archivos:[]}},'known','nonce','Estado actual: COMPLETA'),/not an archive/);
  const thread={...good,original:{...good.original,tipo:'hilo',autor_id:'author'}};
  assert.throws(()=>readingResult(thread,'known','nonce','Estado actual: COMPLETA','someone-else'),/Thread author/);
  assert.equal(readingResult(thread,'known','nonce','Estado actual: COMPLETA','author'),thread);
});
test('image archives require saved binary bytes, correct hash and objective confinement', async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'reading-archive-'));
  const directory=path.join(root,'fuentes','known');
  try {
    await fs.mkdir(directory,{recursive:true});
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5N8AAAAASUVORK5CYII=','base64');
    const entry={ruta:'fuentes/known/image.png',url:'https://example.org/image.png',sha256:createHash('sha256').update(png).digest('hex')};
    await fs.writeFile(path.join(root,entry.ruta),png);
    await verifyImageArchive(root,'known',{archivos:[entry]});
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[{...entry,sha256:'0'.repeat(64)}]}),/hash/);
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[entry,entry]}),/Invalid/);
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[{...entry,ruta:'fuentes/known/../../outside.png'}]}));
    await fs.writeFile(path.join(root,'outside.png'),png);
    await fs.symlink(path.join(root,'outside.png'),path.join(directory,'escape.png'));
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[{...entry,ruta:'fuentes/known/escape.png'}]}),/escaped/);
    const html=Buffer.from('<html>This is a login page, not the promised image</html>');
    await fs.writeFile(path.join(directory,'login.png'),html);
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[{...entry,ruta:'fuentes/known/login.png',sha256:createHash('sha256').update(html).digest('hex')}]}),/Formato no admitido.*login\.png/);
    const mp4=Buffer.from('000000186674797069736f6d','hex');
    await fs.writeFile(path.join(directory,'video.mp4'),mp4);
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[{...entry,ruta:'fuentes/known/video.mp4',sha256:createHash('sha256').update(mp4).digest('hex')}]}),/Formato no admitido.*video\.mp4/);
    await assert.rejects(verifyImageArchive(root,'known',{archivos:[{...entry,ruta:'fuentes/known/missing.png'}]}),{code:'ENOENT'});
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});
test('archiving essential images counts as structural progress without paraphrase', () => {
  const reading={estado:'PARCIAL',fuentes:[],original:{tipo:'articulo',url:'https://example.org',cobertura:'parcial'},imagenes:{estado:'faltan',archivos:[]}};
  assert.notEqual(readingFingerprint(reading),readingFingerprint({...reading,imagenes:{estado:'archivadas',archivos:[{sha256:'abc'}]}}));
});
