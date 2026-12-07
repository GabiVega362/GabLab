import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { routeDecision } from './team.mjs';
import { summaryOf, pageSource, samePageSource } from './pages.mjs';

test('presentation uses the last documentary summary, not the historical one', () => {
  const old = 'Conclusión: antes\nPara ti: antes\nRecomendación: antes\nLímite: antes\nFuentes: https://old.example\n';
  const latest = 'Conclusión: ahora\nPara ti: proyecto\nRecomendación: conservar\nLímite: fuente parcial\nFuentes: https://new.example\n';
  assert.deepEqual(summaryOf(old+'\n## Dictamen nuevo\n'+latest), latest.trim().split('\n'));
  assert.equal(summaryOf('Sin resumen estructurado').length,5);
  assert.ok(summaryOf('Sin resumen estructurado').every(x=>x.includes('consulta la ficha original')));
});

test('historical presentation summaries are bound to the unchanged original', () => {
  const text='Dictamen documental sin cinco líneas';
  const presentation={fichaHash:createHash('sha256').update(text).digest('hex'),resumen:['Conclusión: contraste existente','Utilidad: proyecto','Recomendación: conservar','Límite: sin prueba local','Fuentes: https://source.example']};
  assert.deepEqual(summaryOf(text,presentation),presentation.resumen);
  assert.throws(()=>summaryOf(text+' actualizado',presentation),/no longer matches/);
  assert.throws(()=>summaryOf(text,{...presentation,resumen:['texto sin etiquetas']}),/Invalid historical/);
  const current='Conclusión: nuevo\nPara ti: actual\nRecomendación: mantener\nLímite: sin pruebas\nFuentes: https://new.example';
  assert.equal(summaryOf(current,presentation)[0],'Conclusión: nuevo');
});

test('recommendation priorities survive presentation independently of documentary state', () => {
  for (const priority of ['ALTA','MEDIA','BAJA','SIN APLICACIÓN ACTUAL']) {
    for (const estado of ['COMPLETA','PARCIAL','PENDIENTE','BLOQUEADA']) {
      const recommendation='Recomendación: '+priority+' — DEV-PI: aporte concreto y acción justificada.';
      const text='Conclusión: alcance documentado\nPara ti: una idea del post\n'+recommendation+'\nLímite: sin prueba local\nFuentes: https://source.example';
      const lines=summaryOf(text);
      assert.equal(lines.length,5);
      assert.equal(lines[2],recommendation);
      const source=pageSource('Dockson',[{id:'1',estado,title:'Idea concreta',lines,links:[]}],'revision');
      const [card]=JSON.parse(source.match(/^const cards = (.+);$/m)[1]);
      assert.equal(card.estado,estado);
      assert.deepEqual(card.lines,lines);
    }
  }
  assert.equal(summaryOf('Conclusión: legado\nPara ti: contexto\nRecomendación: esperar\nLímite: sin pruebas\nFuentes: https://source.example')[2],'Recomendación: esperar');
});

test('conceptual titles travel with the specialist assignment without changing the role', () => {
  const routing={specialist:'Dockson',reason:'Es una mejora del harness y del contexto de agentes',titulo:'Mejora del contexto para agentes'};
  assert.equal(routeDecision(JSON.stringify(routing)).titulo,routing.titulo);
  for(const titulo of ['0000000000000000000','ficha.md',null])assert.throws(()=>routeDecision(JSON.stringify({...routing,titulo})),/Invalid conceptual title/);
});

test('equivalent source URL separators can differ in a saved page', () => {
  const expected='const sources = "https://first.example/path · https://second.example/path";\n';
  assert.ok(samePageSource(expected,expected.replace(' · ',' ; ')));
  assert.ok(!samePageSource(expected,expected.replace('first.example','different.example')));
  assert.ok(!samePageSource(expected,expected+'attack();'));
  assert.ok(!samePageSource('Recomendación: adoptar','Recomendación: descartar'));
  assert.ok(!samePageSource('const x = 1;','const x = 2;'));
});

test('a terminal newline does not invalidate a native page receipt', () => {
  const source='const x = "a ";';
  assert.ok(samePageSource(source,source+'\n'));
  assert.ok(samePageSource(source+'\r\n',source+'\n'));
  assert.ok(!samePageSource(source,source.replace('a ','a')));
  assert.ok(!samePageSource(source,source+'\nattack();'));
});

test('a completed pending publication is reconciled before a changed catalog, without accepting foreign edits', async () => {
  const code=await fs.readFile(new URL('./pages.mjs',import.meta.url),'utf8');
  const start=code.search(/    (?:const|let) previous=state\[name\];/);
  const end=code.indexOf('    const workspace=',start)>0?code.indexOf('    const workspace=',start):code.indexOf('    await fs.mkdir(workspace',start);
  assert(start>0 && end>start);
  const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
  const reconcile=new AsyncFunction('db','state','actor','owner','revision','source','workspace','fs','path','hash','samePageSource','pageSource','atomic',
    "const conflicts=[],stateFile='memory-only';for(const name of ['Kelsier','Dockson']){\nif(name==='Dockson')return conflicts.length?'next:'+conflicts.join(','):'unchanged';\n"+code.slice(start,end)+"\nreturn 'publish';}");
  const hash=x=>createHash('sha256').update(x).digest('hex');
  const cards=title=>[{id:'1',title,estado:'COMPLETA',lines:[],links:[]}];
  const oldRevision=hash(JSON.stringify(cards('old'))),pendingCards=cards('saved'),pendingRevision=hash(JSON.stringify(pendingCards));
  const nextRevision=hash(JSON.stringify(cards('next'))),saved=pageSource('Kelsier',pendingCards,pendingRevision);
  const workspace=await fs.mkdtemp(path.join(os.tmpdir(),'page-receipt-'));
  const file=path.join(workspace,'resumen-Kelsier-'+pendingRevision+'.jsx');
  try {
    for(const scenario of ['changed','unchanged','foreign-edit','wrong-receipt','changed-archive','changed-code','public-page']) {
      await fs.writeFile(file,scenario==='changed-archive'?saved.replace('"title":"saved"','"title":"tampered"'):saved+(scenario==='changed-code'?'attack();':''));
      const state={Kelsier:{pageId:'page',revision:oldRevision,sourceHash:hash(pageSource('Kelsier',cards('old'),oldRevision)),pendingRun:'run',pendingRevision,pendingNonce:'nonce-saved'}};
      if(scenario==='unchanged'){delete state.Kelsier.pendingRevision;delete state.Kelsier.pendingNonce;}
      const original=structuredClone(state),revision=scenario==='unchanged'?pendingRevision:nextRevision;
      const source=scenario==='unchanged'?saved:pageSource('Kelsier',cards('next'),nextRevision);
      let writes=0,receipts=0;
      const db={page:{findFirst:async()=>({id:'page',visibility:scenario==='public-page'?'public':'private',versions:[{source:saved+(['foreign-edit','changed-code'].includes(scenario)?'attack();':'\n')}]})},run:{findFirst:async({where})=>{
        assert.deepEqual(where,{userId:'owner',spaceId:'space',id:'run',botId:'bot',routineId:'routine',clientNonce:'routine-run:owner:'+(scenario==='unchanged'?'presentation-bot-'+pendingRevision:'nonce-saved'),status:'completed'});
        receipts++;return scenario==='wrong-receipt'?null:{id:'run'};
      }}};
      const invoke=()=>reconcile(db,state,{id:'bot',routineId:'routine'},{userId:'owner',spaceId:'space'},revision,source,workspace,fs,path,hash,samePageSource,pageSource,async()=>{writes++;});
      if(['changed','unchanged'].includes(scenario)) {
        assert.equal(await invoke(),scenario==='changed'?'publish':'unchanged');
        assert.deepEqual(state.Kelsier,{pageId:'page',revision:pendingRevision,sourceHash:hash(saved+'\n'),runId:'run'});
        assert.equal(writes,1);assert.equal(receipts,1);
      } else {
        if(['foreign-edit','wrong-receipt','changed-code'].includes(scenario))assert.equal(await invoke(),'next:Kelsier');
        else await assert.rejects(invoke,/Pending presentation|privacy changed/);
        assert.deepEqual(state,original);assert.equal(writes,0);
      }
    }
  } finally {await fs.rm(workspace,{recursive:true,force:true});}
});

test('snapshot keeps unverified ideas and all states without executable source interpolation', () => {
  const cards=['COMPLETA','PARCIAL','PENDIENTE','BLOQUEADA'].map((estado,i)=>({id:String(i),estado,title:'</script><script>attack</script>',lines:['no probado'],links:[]}));
  const source=pageSource('Dockson',cards,'revision');
  assert.ok(!source.includes('</script>'));
  for(const {estado} of cards)assert.ok(source.includes(estado));
  assert.ok(source.includes('no probado'));
  assert.ok(!source.includes('ReplyButton'));
  assert.ok(!source.includes('Toggle'));
  assert.throws(()=>pageSource('Tindwyl',cards,'revision'),/Not a research publisher/);
  assert.throws(()=>pageSource('Pam',cards,'revision'),/Not a research publisher/);
});
