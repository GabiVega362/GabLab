const bermellon = '#ac2b1b';
const pliego = {width:'min(90%,1210px)', margin:'auto'};
const titular = {fontWeight:500, lineHeight:1.04, letterSpacing:'-.035em', textWrap:'balance', margin:0};
const rubrica = {...folioTag, color:bermellon, fontWeight:700};
const pulsable = {...folioBtn, font:'inherit', letterSpacing:'inherit', textAlign:'inherit', padding:0};

function Cabecera({vista, navegar, movil}) {
  const dia = new Intl.DateTimeFormat('es-ES',{dateStyle:'full',timeZone:'UTC'}).format(new Date(edicion.fecha+'T00:00:00Z'));
  const secciones = guardadoDisponible ? ['Hoy','Temas','Histórico','Favoritos'] : ['Hoy'];
  const adorno = {width:'3em',height:'.65em',background:bermellon,clipPath:'polygon(0 50%,80% 34%,90% 0,100% 50%,90% 100%,80% 66%)'};
  return <header style={pliego}>
    <div style={{display:'grid',gridTemplateColumns:movil?'1fr auto':'1fr auto 1fr',alignItems:'center',padding:movil?'9px 0 15px':'26px 0 19px',fontSize:movil?13:17}}>
      <time dateTime={edicion.fecha}>{dia[0].toUpperCase()+dia.slice(1)}</time>
      <button onClick={()=>navegar('Hoy')} style={{...pulsable,gridArea:movil?'2 / 1 / 3 / -1':'1 / 2',justifySelf:'center',width:movil?'min(82%,310px)':'clamp(254px,29vw,402px)'}}>
        <span style={{display:'flex',alignItems:'center',justifyContent:'center',gap:'1em',font:'700 clamp(9px,1vw,12px) Arial',letterSpacing:'.21em',margin:'0 0 .6em'}}><span style={adorno}/>LA TIRADA PRIVADA DE<span style={{...adorno,transform:'rotate(180deg)'}}/></span>
        <Rotulo/>
      </button>
      <span style={{display:'flex',alignItems:'center',gap:6,justifySelf:'end',color:bermellon}}><Alba/>{movil?null:'Elend'}</span>
    </div>
    <nav aria-label="Revista" style={{display:'flex',alignItems:'center',justifyContent:movil?'space-between':'center',gap:movil?0:48,borderBlock:'1px solid',boxShadow:'0 -4px #f8f2e3,0 -6px currentColor',fontSize:movil?'clamp(14px,4vw,17px)':18}}>
      {secciones.map(t=><button key={t} aria-current={vista===t?'page':undefined} onClick={()=>navegar(t)} style={{...pulsable,minHeight:48,color:vista===t?bermellon:'inherit',borderBottom:'3px solid '+(vista===t?bermellon:'transparent')}}>{t==='Hoy'?'Portada':t}</button>)}
    </nav>
    {guardadoDisponible && !['Hoy','Temas'].includes(vista) && <div style={{display:'flex',gap:24}}>{['Archivados','Papelera'].map(t=><button key={t} style={action} onClick={()=>navegar(t)}>{t}</button>)}</div>}
    {!guardadoDisponible && <p>Modo de lectura. Abre la revista en tu sesión de Rakazo para acceder a tu biblioteca.</p>}
  </header>;
}

function Folios({mesas,guardarFicha,reset}) {
  const movil=useAncho()<760;
  const [id,abrir]=useState('');
  const [ultima,marcar]=useEstadoAlba('alba.ultima','');
  const [marca,guardarMarca]=useEstadoAlba('alba.posicion',{});
  const [grande,ampliar]=useEstadoAlba('alba.grande',false);
  const [serena,serenar]=useEstadoAlba('alba.serena',false);
  const inicio=useRef(null), retorno=useRef(null), destino=useRef(0);
  const a=mesas.find(x=>x.id===id), primera=mesas[0], siguiente=mesas[mesas.indexOf(a)+1];
  useEffect(()=>{abrir('')},[reset]);
  function ir(x) {
    if(a) guardarMarca({id,y:window.scrollY});
    else retorno.current=window.scrollY;
    destino.current=x ? (!a && x.id===ultima && marca.id===x.id ? marca.y : 0) : retorno.current;
    if(x) marcar(x.id);
    abrir(x?.id||'');
  }
  useEffect(()=>{
    if(retorno.current!==null){
      inicio.current?.focus({preventScroll:true});
      window.scrollTo(0,destino.current||0);
    }
    if(!id)return;
    let timer;
    const guardar=()=>{clearTimeout(timer);timer=setTimeout(()=>guardarMarca({id,y:window.scrollY}),1000)};
    window.addEventListener('scroll',guardar,{passive:true});
    return ()=>{clearTimeout(timer);window.removeEventListener('scroll',guardar)};
  },[id]);
  if(!primera)return <p style={pliego}>{edicion.cobertura.sinLecturas?'Hoy no hay lecturas nuevas verificadas. Puedes consultar el histórico.':'No quedan lecturas activas en esta edición.'}</p>;
  const bajada=primera.body.find(c=>c.type==='p' && typeof c.props.children==='string')?.props.children||'';
  const corte=bajada.lastIndexOf('. ',244);
  const resumen=bajada.length<=245?bajada:corte>=100?bajada.slice(0,corte+1):bajada.slice(0,245).replace(/\s+\S*$/,'')+'…';
  const vinetas=['lluvia','gramofono','tren','luna','isla','libro','disco'];
  return <div ref={inicio} tabIndex={-1} style={{...pliego,outline:'none'}} onKeyDown={e=>{if(a&&e.key==='Escape')ir(null)}}>
    {a?<article style={{maxWidth:serena?650:740,margin:'0 auto 60px'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid',padding:'8px 0'}}>
        <button style={folioBtn} onClick={()=>ir(null)}>← Portada</button>
        <button style={folioBtn} aria-pressed={serena} onClick={()=>serenar(v=>!v)}>{serena?'Salir de lectura serena':'Lectura serena'}</button>
        <button style={folioBtn} aria-label="Letra grande" aria-pressed={grande} onClick={()=>ampliar(v=>!v)}>Aa</button>
      </div>
      <header style={{margin:'36px 0 24px'}}><span style={rubrica}>{a.tema}</span><h1 style={{...titular,fontSize:'clamp(36px,5vw,68px)',marginTop:14}}>{a.titulo}</h1></header>
      <div style={{fontSize:grande?25:movil?19:21,lineHeight:1.58}}>
        {a.body.map((c,k)=>c.type===Image?<figure key={k} style={{margin:'24px 0'}}><Image src={c.props.src} alt={c.props.alt} caption={c.props.caption} fit="contain"/></figure>:<div key={k}>{c}</div>)}
      </div>
      {!serena&&<Remate/>}
      {guardarFicha(a.body)}
      {guardadoDisponible&&<Lapiz key={a.id} id={a.id}/>}
      <footer style={{display:'flex',justifyContent:'space-between',gap:12,borderTop:'1px solid',marginTop:24}}>
        <button style={folioBtn} onClick={()=>ir(null)}>← Volver a portada</button>
        {siguiente&&<button style={action} onClick={()=>ir(siguiente)}>Siguiente lectura →</button>}
      </footer>
    </article>:<>
      <section style={{display:'grid',gridTemplateColumns:movil?'1fr':'45% 55%',alignItems:'center',padding:movil?'20px 0':'27px 0',textAlign:movil?'center':'left'}}>
        <div>
          <span style={rubrica}>{primera.tema}</span>
          <h1 style={{...titular,marginTop:14,fontSize:primera.titulo.length>50?'clamp(32px,3.8vw,56px)':'clamp(39px,5.6vw,80px)'}}><button style={{...pulsable,lineHeight:'inherit',textWrap:'balance'}} onClick={()=>ir(primera)}>{primera.titulo}</button></h1>
          {movil&&<Estampa tipo="tejados"/>}
          {resumen&&<p style={{margin:movil?'12px auto':'18px 0',maxWidth:'24em',fontSize:'clamp(18px,1.55vw,23px)',lineHeight:1.4,textWrap:'pretty'}}>{resumen}</p>}
          <button style={{...pulsable,display:'inline-flex',gap:12,alignItems:'center',color:bermellon}} onClick={()=>ir(primera)}>{ultima===primera.id?'Retomar lectura':'Leer el artículo'} <Flecha/></button>
        </div>
        {!movil&&<Estampa tipo="tejados"/>}
      </section>
      <div style={{display:'grid',gridTemplateColumns:movil?'1fr':'repeat(2,minmax(0,1fr))',borderBottom:'1px solid'}}>
        {mesas.slice(1).map((x,i)=><div key={x.id} style={{borderTop:'1px solid',display:'flex',alignItems:'center',padding:'22px 0',gridColumn:!movil&&i%2===0&&i===mesas.length-2?'1/-1':'auto'}}>
          <div style={{width:'100%',display:'flex',alignItems:'center',gap:movil?14:22,paddingInline:movil?0:i%2?'26px 0':'0 26px',borderLeft:!movil&&i%2?'1px solid':'none'}}>
            <div style={{width:movil?68:96,flexShrink:0}}><Estampa tipo={vinetas[i%vinetas.length]}/></div>
            <div><span style={rubrica}>{x.tema}</span><h2 style={{...titular,fontSize:'clamp(23px,2.1vw,31px)',marginTop:7}}><button style={pulsable} onClick={()=>ir(x)}>{x.titulo}</button></h2>{x.id===ultima&&<small>Retomar lectura</small>}</div>
          </div>
        </div>)}
      </div>
      <Remate/>
    </>}
  </div>;
}
