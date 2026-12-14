  const vinetas=['lluvia','gramofono','tren','luna','isla','libro','disco'];
  const ilustracion=(i,size)=><span aria-hidden="true" style={{display:'block',width:size,flexShrink:0}}><Estampa tipo={vinetas[i%vinetas.length]}/></span>;
  const campo={...pulsable,borderBottom:'1px solid',fontSize:16,padding:'6px 0',maxWidth:'100%',minWidth:0};
  const acciones=p=>vista==='Hoy'?gestion(p):null;
  const leerBoton=p=><button style={{...pulsable,fontStyle:'italic',fontSize:15}} onClick={e=>abrir(p,e)}>{fecha(p.ed)} ↗</button>;
  const fila=(p,i)=><article key={p.id} style={{display:'flex',alignItems:'center',gap:movil?8:16,borderTop:'1px solid',padding:movil?'18px 0':'28px 0'}}>
    {ilustracion(i,movil?54:94)}
    <div style={{flex:1,minWidth:0}}>
      <span style={rubrica}>{p.tema}</span>
      <h2 style={{...titular,fontSize:'clamp(22px,2.1vw,31px)',margin:'6px 0'}}>
        <button style={pulsable} onClick={e=>abrir(p,e)}>{p.titulo}</button>
      </h2>
      {vista==='Favoritos'&&foliosFavoritos[p.id]?<TextLink href={foliosFavoritos[p.id]}>Abrir ficha privada</TextLink>:leerBoton(p)}{acciones(p)}</div>{estrella(p)}</article>;
  const temas=[...new Set(base.map(p=>p.tema))].sort();
  const fechas=[...new Set(resultados.map(p=>p.ed))].sort((a,b)=>b.localeCompare(a));
  const notas=piezas.filter(p=>!estado[p.id]&&notasAlba[p.id]?.trim());
  const recuento=n=>n===1?'1 lectura':n+' lecturas';
  // Índice
    {activo&&<section style={{...pliego,padding:'32px 0'}}>
      <header style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',gap:18,flexWrap:'wrap',marginBottom:24}}>
        <h1 style={{...titular,fontSize:'clamp(44px,6vw,82px)'}}>{vista}</h1>
        <div style={{display:'flex',flexWrap:'wrap',gap:16,maxWidth:'100%'}}>
          {(vista!=='Temas'||movil)&&<select aria-label="Tema" style={{...campo,width:movil?'50%':'auto'}} value={activo.tema} onChange={e=>cambiar('tema',e.target.value)}>
            <option value="">Todos los temas</option>{temas.map(t=><option key={t}>{t}</option>)}
          </select>}
          <input type="search" aria-label="Buscar lecturas" placeholder="Buscar lecturas…" style={{...campo,width:movil?'42%':180}} value={activo.query} onChange={e=>cambiar('query',e.target.value)}/>
        </div>
      </header>
      {vista==='Temas'&&!movil&&<div role="group" aria-label="Elegir tema" style={{display:'flex',gap:22,flexWrap:'wrap',marginBottom:26}}>
        {['',...temas].map((t,i)=><button key={t} aria-pressed={activo.tema===t} onClick={()=>cambiar('tema',t)} style={{...pulsable,display:'flex',gap:8,alignItems:'center',fontSize:19,color:activo.tema===t?bermellon:'inherit',borderBottom:'2px solid '+(activo.tema===t?bermellon:'transparent'),paddingBottom:5}}>
          {t&&ilustracion(i-1,42)}{t||'Todos'}
        </button>)}
      </div>}
      {vista==='Histórico'&&activo.ed!=='todos'&&<button style={{...pulsable,color:bermellon,marginBottom:24}} onClick={()=>cambiar('ed','todos')}>← Todas las ediciones · {fecha(activo.ed)}</button>}
      <div aria-live="polite">
        {!resultados.length?<p>{activo.query||activo.tema?'No hay coincidencias.':vista==='Favoritos'?'Cuando marques una lectura con la estrella, aparecerá aquí.':'No hay lecturas en esta sección.'}</p>:
        vista==='Histórico'&&activo.ed==='todos'?fechas.map((d,i)=>{
          const grupo=resultados.filter(p=>p.ed===d);
          return <button key={d} style={{...pulsable,width:'100%',display:'flex',gap:movil?15:32,alignItems:'center',borderTop:'1px solid',padding:'24px 0'}} onClick={()=>cambiar('ed',d)}>
            {ilustracion(i,movil?60:108)}
            <span style={{flex:1}}><span style={rubrica}>{fecha(d)}</span>
              <span style={{...titular,display:'block',margin:'8px 0',fontSize:'clamp(24px,2.7vw,39px)'}}>{grupo[0].titulo}</span>
              {movil&&<small>{recuento(grupo.length)}</small>}
            </span>
            {!movil&&<span>{recuento(grupo.length)}</span>}<Flecha/>
          </button>
        }):<div style={{display:'grid',gridTemplateColumns:ancho<860?'1fr':'repeat(2,minmax(0,1fr))',columnGap:44}}>{resultados.map(fila)}</div>}
      </div>
      {vista==='Favoritos'&&notas.length>0&&<section style={{borderTop:'1px solid',paddingTop:20}}>
        <h2 style={titular}>Tus notas al margen</h2>
        {notas.map(p=><div key={p.id}><button style={folioBtn} onClick={e=>abrir(p,e)}>{p.titulo} →</button><p>{notasAlba[p.id]}</p></div>)}
      </section>}
      <Remate/>
    </section>}
