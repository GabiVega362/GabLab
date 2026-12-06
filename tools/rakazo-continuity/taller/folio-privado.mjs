// Al alba, Taller v61: portada del avance y lectura de mesa para cada guardado.
const layout = `const serif = "'Bitstream Charter',Georgia,serif";
const marco = {width:'min(89%,1320px)',margin:'0 auto'};
const etiqueta = {font:'650 11px/1.45 system-ui,sans-serif',letterSpacing:'.14em',textTransform:'uppercase'};
const titular = {margin:'8px 0',lineHeight:1.04,letterSpacing:'-.047em',fontWeight:500};
function Apartado({heading,children}) {
  return <section style={{margin:'28px 0',borderTop:'1px solid #aa9782',paddingTop:14}}><h2 style={{...titular,color:'#7d2d2c',fontSize:'clamp(23px,3vw,34px)'}}>{heading}</h2>{children}</section>;
}
function Parrafo({children}) { return <p style={{margin:'13px 0',whiteSpace:'pre-line'}}>{children}</p>; }
function Grabado({src,alt,caption}) {
  return <div role="group" aria-label={alt} style={{minWidth:0,margin:'12px 0',padding:'10px',background:'#ecdfce',border:'1px solid #aa9782'}}><Image src={src} alt={alt} fit="contain"/><p style={{margin:'10px 4px 2px',font:'500 15px/1.5 system-ui,sans-serif',color:'#47332a'}}>{caption}</p></div>;
}
function Pasaje({children,figures}) {
  return <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,360px),1fr))',gap:'0 32px',alignItems:'start'}}><div style={{minWidth:0}}>{children}</div><div style={{minWidth:0}}>{figures}</div></div>;
}
function FolioPrivado({title,portada,children}) {
  const [ancho,medir] = useState(window.innerWidth);
  useEffect(()=>{const ajustar=()=>medir(window.innerWidth);window.addEventListener('resize',ajustar);return ()=>window.removeEventListener('resize',ajustar)},[]);
  const alto = ancho<760 ? 246 : Math.round(Math.min(440,Math.max(302,ancho*.31)));
  return <main lang="es" style={{minHeight:'100vh',background:'#dfd0bc',color:'#30251f',font:'16px/1.55 '+serif,colorScheme:'light',overflowWrap:'anywhere'}}>
    <header style={{background:'#403437',color:'#f9ebdc'}}><div style={{...marco,minHeight:60,display:'flex',alignItems:'center',font:'500 clamp(20px,2.1vw,30px) Georgia,serif',letterSpacing:'-.04em'}}><span aria-hidden="true" style={{color:'#dda77c',fontSize:19,marginRight:8}}>♢</span>El taller de Kelsier</div></header>
    {portada&&<section style={{height:alto,position:'relative',isolation:'isolate',overflow:'hidden',background:'#38271e',color:'#ffeeda'}}>
      <div aria-hidden="true" inert style={{position:'absolute',inset:0,zIndex:-1,pointerEvents:'none'}}><Image src="image:alba-refugio" height={alto} alt=""/></div>
      <div style={{...marco,height:'100%',display:'flex',flexDirection:'column',justifyContent:'center',textShadow:'0 2px 6px #241715'}}><span style={etiqueta}>La tirada del Taller</span><p style={{fontSize:'clamp(90px,10.7vw,159px)',lineHeight:.96,letterSpacing:'-.09em',fontWeight:500,margin:'0 0 0 -.055em'}}>Al alba<span style={{color:'#da9d73'}}>.</span></p><p style={{fontSize:'clamp(17px,2vw,23px)',fontStyle:'italic',margin:'1px 0 10px'}}>Una mañana en Luthadel</p></div>
    </section>}
    <article style={{...marco,maxWidth:portada?1080:1240,padding:'32px 0 42px','--rk-accent':'#702824'}}>
      <header style={{borderBottom:'1px solid #aa9782',paddingBottom:20}}><span style={etiqueta}>{portada?'Avance editorial':'Favoritos / Lectura guardada'}</span><h1 style={{...titular,fontSize:'clamp(34px,5.3vw,82px)'}}>{title}</h1><i>Cuaderno de Elend · Al alba</i></header>
      <div style={{maxWidth:portada?'68ch':undefined,margin:'30px auto',fontSize:'clamp(18px,1.5vw,21px)',lineHeight:1.6}}>{children}</div>
    </article>
  </main>;
}
`;

export function folioPrivado(source, { portada = false } = {}) {
  const root = /^  return <Page title=(.+) lang="es" width="wide">$/m;
  if (!root.test(source) || !/^  <\/Page>;$/m.test(source)) throw Error('Formato inesperado del folio privado');
  const code = source.replace(root, `  return <FolioPrivado title=$1${portada ? ' portada' : ''}>`)
    .replace(/^  <\/Page>;$/m, '  </FolioPrivado>;')
    .replace(/^(    )<(\/?)(Section)\b/gm, '$1<$2Apartado')
    .replace(/^(      )<Text>(.*)<\/Text>$/gm, '$1<Parrafo>$2</Parrafo>')
    .replace(/^(      )<Image src="image:figura-/gm, '$1<Grabado src="image:figura-');
  // The actual image is only referenced by the advance, not by each saved item.
  return (portada ? layout : layout.replace(/^    \{portada&&<section[\s\S]*?^    <\/section>\}\n/m, '')) + '\n' + code;
}
