import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {preparedEdits,readPreparedEdits} from './save-prepared.mjs';
import {botId,routineId} from './preparar-automatica.mjs';
import {pageId} from './tirada-nativa.mjs';

const sha=text=>createHash('sha256').update(text).digest('hex');
const current='cabecera archivo histórico';
const replace='literal $& '+ 'á'.repeat(9000);
const edits=[{find:'cabecera',replace}];
const today='2026-12-05';
const packet={estado:'listo',date:today,baseVersion:56,baseSha:sha(current),expectedSha:sha(replace+' archivo histórico'),redaccion:'draft',revision:'review',args:{pageId,edits}};

test('guarda el parche íntegro sin reinterpretar caracteres y rechaza cambios o falta de aprobación',()=>{
 assert.deepEqual(preparedEdits(packet,current+'\n',56,today),edits);
 assert.throws(()=>preparedEdits(packet,current,57,today),/cambió/);
 assert.throws(()=>preparedEdits(packet,current+' editado',56,today),/cambió/);
 assert.throws(()=>preparedEdits(packet,current,56,'2026-12-06'),/aprobada/);
 assert.throws(()=>preparedEdits({...packet,revision:null},current,56,today),/aprobada/);
 assert.throws(()=>preparedEdits({...packet,expectedSha:sha('otro')},current,56,today),/Huella/);
 assert.throws(()=>preparedEdits({...packet,args:{pageId,edits:[{find:'a',replace:'x'}]}},current,56,today),/única/);
});

test('la rutina de redacción del mismo bot no puede usar el guardado editorial',async()=>{
 const run={routineId,trigger:'routine',userId:'owner',spaceId:'space',clientNonce:'routine-run:owner:elend-redaccion-x'};
 const page={id:pageId,botId,groupId:null,userId:'owner',spaceId:'space',visibility:'private',currentVersion:56};
 await assert.rejects(readPreparedEdits({run,bot:{id:botId},thread:{groupId:null}},page,current),/Fuera de la rutina/);
});
