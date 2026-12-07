import test from 'node:test';
import assert from 'node:assert/strict';
import {waitingNotice,closure} from './notices.mjs';
const names=new Map([['bot1','Dockson']]);
const r={id:'r',botId:'bot1',status:'waiting_input'};
test('wait before dispatch is visible without attributing a different chat to the active ficha',()=>{
  assert.match(waitingNotice(r,names,null,false),/Antes del siguiente reparto/);
  const active={id:'123',deliveries:{x:{runId:'other'}}};
  assert.equal(waitingNotice(r,names,active,false),null);
  active.deliveries.x.runId='r';assert.match(waitingNotice(r,names,active,true),/Ficha 123/);
  assert.equal(waitingNotice({...r,status:'completed'},names,active,true),null);
});
test('closure counts only the authorized index and labels deferred partials as open',()=>{
  const result=closure({a:{estado:'COMPLETA'},b:{estado:'PARCIAL'},c:{estado:'BLOQUEADA'}},['a','b'],{reason:'no_progress'},['b']);
  assert.match(result,/1 completas, 1 parciales/);assert.match(result,/b: PARCIAL \(aplazada\)/);assert.doesNotMatch(result,/c: BLOQUEADA/);
});
