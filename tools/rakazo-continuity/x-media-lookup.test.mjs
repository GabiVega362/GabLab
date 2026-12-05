import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {lookupArticleMediaOnce} from './x-media-lookup.mjs';
import {citedMediaGaps} from './supervisor.mjs';

const id='2000000000000000001', cited='2000000000000000002', a='3_2000000000000000003', b='3_2000000000000000004', c='3_2000000000000000005';
test('solo pide medios sin URL de un Article citado y aún no archivados',()=>{
  const post={id,article:{plain_text:'Own',cover_media:a},referenced_tweets:[{id:cited,type:'quoted'}]};
  const includes={tweets:[{id:cited,article:{media_entities:[a,b,c]}}],media:[{media_key:b,url:'https://example.test/x'}]};
  assert.deepEqual(citedMediaGaps(post,includes,[{ruta:`fuentes/${id}/x-media-${c}-hash.jpg`,type:'photo'}]),new Map([[cited,new Set([a])]]));
});

test('reserva una sola consulta antes de red, filtra la respuesta y no reintenta fallos',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'x-media-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  let calls=0;
  const connect=async()=>async id=>{calls++;return {successful:true,data:{data:{id},includes:{media:[{media_key:a},{media_key:b}]}}};};
  const run=()=>lookupArticleMediaOnce(root,cited,new Set([a]),connect);
  await Promise.all([run(),run()]);
  assert.deepEqual(await run(),[{media_key:a}]);
  assert.deepEqual(await lookupArticleMediaOnce(root,cited,new Set([b]),connect),[{media_key:b}]);
  assert.equal(calls,1);
  await assert.rejects(lookupArticleMediaOnce(root,id,new Set([a]),async()=>async()=>{throw Error('timeout');}),/timeout/);
  assert.deepEqual(await lookupArticleMediaOnce(root,id,new Set([a]),connect),[]);
  assert.equal(calls,1);
});
