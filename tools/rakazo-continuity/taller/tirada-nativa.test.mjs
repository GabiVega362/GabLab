import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {nativeEdition,pageId,serializePacket} from './tirada-nativa.mjs';

const ids = ['1000000000000000001','1000000000000000002','1000000000000000003'];
const rows = ids.map(id=>({id,titulo:'Una lectura',url:`https://x.com/i/status/${id}`}));
const archive = 'https://example.test/archivo';
const hash = createHash('sha256').update(JSON.stringify(ids.slice(0,1))).digest('hex');
const source = `const edicion = {
  fecha: "2026-12-04",
  etiqueta: "Edición · 2026-12-04",
  cobertura: ${JSON.stringify({fecha:'2026-12-04',desde:0,hasta:1,hash,archivo:archive})},
  historico: [{"tema":"otro","fichas":[]}],
  piezas: [
    ${JSON.stringify({seccion:'Todos los guardados nuevos',enlaces:[rows[0],{url:archive}]})},
  ],
};
const tinta = 'black';
const guard=()=>coleccion.current={...coleccion.current,a:1};
const saved={ed:anteriores[id]??(hoy?edicion.fecha:'')};
const render=()=> <>
    {<Edicion estado={estado} menu={[["anterior","vin","Modelos"]]} coleccion={coleccion} visible={vista==='Hoy'} guardarFicha={guardar}>
      <h3>Una lectura de ayer</h3><p>Texto anterior</p>
    </Edicion>}
</>;
const key='taller.favoritos';
`;
const entries = ids.slice(1).map((id,i)=>({id,title:'Lectura '+i,art:'vin',topic:'Modelos',paragraphs:['Explicación <comprobada> de la fuente '+i],links:[['https://example.test/informe','Informe']]}));
let live={source,version:56};

test('la próxima tirada guarda anclas exactas y conserva lecturas, fechas, enlaces y estado anteriores',()=>{
  const result=nativeEdition(live,rows,'2026-12-05',entries);
  assert.equal(result.args.pageId,pageId);
  assert.equal(result.baseVersion,56);
  assert.match(result.source,/2026-12-05/);
  assert.match(result.source,/visible=\{false\}[^\n]*\n[^\n]*Una lectura de ayer/);
  assert.match(result.source,/taller\.favoritos/);
  assert.match(result.source,/\\u003ccomprobada>/);
  assert(result.source.includes('"id":"'+ids[0]+'","titulo":"Una lectura","original":"'+rows[0].url+'","fecha":"2026-12-04"'));
  assert.equal(nativeEdition({source:result.source,version:57},rows,'2026-12-06',[]),null);
  const nextRow={id:'1000000000000000004',titulo:'Otra',url:'https://x.com/i/status/1000000000000000004'};
  const next=nativeEdition({source:result.source,version:57},[...rows,nextRow],'2026-12-06',[{...entries[0],id:nextRow.id}]);
  assert.equal((next.source.match(/visible=\{vista==='Hoy'\}/g)??[]).length,1);
  assert.equal((next.source.match(/visible=\{false\}/g)??[]).length,2);
});

test('no publica en vacío, desorden, al repetir, con ancla ambigua o paquete demasiado grande',()=>{
  assert.equal(nativeEdition(live,rows.slice(0,1),'2026-12-05',[]),null);
  assert.equal(nativeEdition(live,rows,'2026-12-04',[]),null);
  assert.throws(()=>nativeEdition(live,[rows[1],rows[0],rows[2]],'2026-12-05',entries),/checkpoint/);
  assert.throws(()=>nativeEdition(live,rows,'2026-12-05',entries.slice(1)),/cobertura/);
  assert.throws(()=>nativeEdition(live,rows,'2026-12-05',[...entries].reverse()),/cobertura/);
  assert.throws(()=>nativeEdition({...live,source:source+'\n  fecha: "2026-12-04",\n'},rows,'2026-12-05',entries),/única/);
  const {args}=nativeEdition(live,rows,'2026-12-05',entries.map(e=>({...e,paragraphs:['á'.repeat(6000)]})));
  assert.throws(()=>serializePacket(args),/límite/);
});

test('la lectura pagina por líneas completas aunque el paquete supere 12.000 caracteres',()=>{
  const packet={estado:'listo',args:{pageId,edits:[{find:'a',replace:'ó'.repeat(8000)},{find:'b',replace:'\\'.repeat(2600)}]}};
  const text=serializePacket(packet);assert(text.length>12000);assert.deepEqual(JSON.parse(text),packet);
  assert(text.split('\n').every(line=>JSON.stringify(line).length<=11000));
  assert.throws(()=>serializePacket({text:'\\'.repeat(4000)}),/límite/);
});
