import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const arte = readFileSync(new URL('luthadel-arte.jsx', import.meta.url), 'utf8');
const lector = readFileSync(new URL('luthadel.jsx', import.meta.url), 'utf8');
const cabecera = `  return <main lang="es" style={{position:'relative',isolation:'isolate',minHeight:'100vh',background:'#f8f2e3',color:'#201c20',font:'18px/1.5 Georgia,serif',colorScheme:'light',overflowWrap:'anywhere'}}><Papel/><div>
    <Cabecera vista={vista} movil={movil} navegar={t=>{ver(t);seguir(x=>x+1);window.scrollTo(0,0)}}/>`;

// Sustitución única de la presentación de Alba. Las lecturas, el registro de
// fichas y los enlaces privados siguen perteneciendo a la Page de partida.
export function adaptarLuthadel(source) {
  const edits = [];
  function sustituir(find, replace) {
    if (!find || source.split(find).length !== 2) throw Error('Ancla de Alba ausente o ambigua');
    edits.push({find, replace});
    source = source.replace(find, () => replace);
  }
  function linea(prefijo, hash, replace) {
    const matches = source.split('\n').filter(l => l.startsWith(prefijo));
    if (matches.length !== 1 || createHash('sha256').update(matches[0]).digest('hex') !== hash) {
      throw Error('Presentación de Alba desconocida: '+prefijo);
    }
    sustituir(matches[0], replace);
  }
  linea('function Folios(', 'd675a628254289e341f7b4787c386ec0765eb80c4ba8736341c5138640401b11', arte + '\n' + lector);
  linea('  return <main lang="es"', '19be0d60b8b0146c35ee3aea504d8d754b46e86638163439a069c82df024800d', cabecera);
  sustituir('useState({Histórico:filtroInicial,', 'useState({Temas:filtroInicial,Histórico:filtroInicial,');
  if (Buffer.byteLength(source) > 256 * 1024) throw Error('Luthadel supera el límite de la Page');
  return {source, edits};
}

// Segunda pasada sobre la versión 71. Se conserva el contrato textual de
// tirada-nativa y enlaces-favoritos, incluidos los folios privados.
export function adaptarIndice(source) {
  if (createHash('sha256').update(source).digest('hex') !== 'a3bc536edfeef0d0780c10eef0fd7d06bbd4ccf4058f89c582f3688f9e8ea7ef') throw Error('Se esperaba la versión 71 de Luthadel');
  const lines=source.split('\n'), edits=[];
  function bloque(a,b,replace) {
    const find=lines.slice(a-1,b).join('\n');
    if(source.split(find).length!==2) throw Error('Ancla ambigua: '+a);
    edits.push({find,replace});
    source=source.replace(find,()=>replace);
  }
  const [filas,indice]=readFileSync(new URL('luthadel-indice.jsx',import.meta.url),'utf8').split('  // Índice\n');
  const admin=lines.findIndex(l=>l.includes("!['Hoy','Temas'].includes(vista)"))+1;
  bloque(admin,admin,'    {/* La organización de la biblioteca se encuentra al pie. */}');
  bloque(413,413,` useEffect(()=>{
   coleccion.current={...coleccion.current,...Object.fromEntries(secciones.map(h=>[clave(h.body),h.body]))};
   secciones.forEach((h,n)=>{
     const id=clave(h.body);
     if(id)coleccion.indice[id]={titulo:h.titulo,tema:menu?.[n]?.[2],orden:n};
   });
 },[children]);`);
  bloque(418,418,"  const ancho=useAncho(),movil=ancho<=700;");
  bloque(419,419,lines[418].replace('[mesa,elegir]=useState(0),',''));
  bloque(438,438,lines[437].replace('[vista,mesa,paso]','[vista,paso]'));
  bloque(424,424,lines[423].replace('coleccion=useRef({})','registro=useRef({current:{},indice:{}}),coleccion=registro.current'));
  bloque(426,432,`  const activo=filtros[vista];
  function temaDe(p){
    if(!/^Guardados(?: ·|$)/.test(p.tema))return p.tema;
    if(/jailbreak/i.test(p.titulo))return 'Seguridad';
    if(/agents[.]md|codex/i.test(p.titulo))return 'Agentes';
    if(/modelo|tokens/i.test(p.titulo))return 'Modelos e inferencia';
    return 'Herramientas y aprendizaje';
  }
  const catalogo=piezas.map(p=>{
    const f=coleccion.indice[p.id];
    return {...p,titulo:f?.titulo||p.titulo,tema:f?.tema||temaDe(p),orden:f?.orden??Infinity};
  }).sort((a,b)=>b.ed.localeCompare(a.ed)||a.orden-b.orden);`);
  bloque(433,433,lines[432].replace('piezas.filter','catalogo.filter'));
  bloque(439,439,'  const detalle=catalogo.find(p=>p.id===id);');
  bloque(442,445,lines[441].replace('const acciones=', 'const gestion=')+'\n'+filas.trimEnd());
  bloque(515,530,indice.trimEnd());
  bloque(532,532,`    <footer style={{...pliego,borderTop:'1px solid',display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',padding:'14px 0'}}>
      <span style={rubrica}>Luthadel · Tirada privada</span>
      {guardadoDisponible&&<div style={{display:'flex',gap:22}}>{['Archivados','Papelera'].map(t=><button key={t} style={folioBtn} onClick={()=>{ver(t);window.scrollTo(0,0)}}>{t}</button>)}</div>}
    </footer>`);
  bloque(534,535,lines[533].split(' style=')[0]+` style={{boxSizing:'border-box',width:'min(850px,100%)',maxWidth:'100%',maxHeight:'100%',color:'#201c20',background:'#f8f2e3',border:0,padding:movil?'16px':'30px 60px',font:'20px/1.55 Georgia,serif',overflowWrap:'anywhere'}}>
      {detalle&&<><header style={{display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid',marginBottom:26}}>
        <button style={folioBtn} onClick={()=>dialogo.current?.close()}>← {vista}</button>{estrella(detalle)}
      </header>
      <span style={rubrica}>{detalle.tema} · {fecha(detalle.ed)}</span>
      <h1 id="taller-ficha" tabIndex={-1} ref={tituloDetalle} style={{...titular,outline:'none',fontSize:'clamp(34px,4.6vw,62px)',margin:'12px 0 30px'}}>{detalle.titulo}</h1>
      {!coleccion.current[id]&&detalle.resumen.split('\\n\\n').filter(Boolean).map((t,i)=><p key={i}><Enfasis texto={t}/></p>)}`);
  bloque(536,536,'      {coleccion.current[id]?.map((c,k)=>c.type===Image?<figure key={k} style={{margin:0}}><Image src={c.props.src} alt={c.props.alt} caption={c.props.caption} fit="contain"/></figure>:<div key={k}>{c}</div>)}{detalle.lectura.map'+lines[535].split('{detalle.lectura.map')[1]);
  bloque(538,538,'      <Remate/><Lapiz key={detalle.id} id={detalle.id}/>{gestion(detalle)}</>}');
  return {source,edits};
}
