import {createHash} from 'node:crypto';
import {bookmarkEdition} from '../revista.mjs';

export const pageId = 'REPLACE_EDITORIAL_PAGE_ID';
const sha = text => createHash('sha256').update(text).digest('hex');
const q = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const idOf = url => /^https:\/\/x\.com\/i\/status\/(\d{10,25})$/.exec(url)?.[1];
const section = '    {"seccion":"Todos los guardados nuevos"';
const today = "visible={vista==='Hoy'}";
const hidden = 'visible={false}';
const fields = line => JSON.parse(line.slice(line.indexOf(':') + 1).trim().replace(/,$/, ''));

// Only the approved Taller layout; preserve the full JSX of earlier readings and its native state keys.
export function nativeEdition({source, version}, rows, day, entries) {
  const lines = source.split('\n');
  const checkpoint = lines.find(line => line.startsWith('  cobertura: '));
  const priorPiece = lines.find(line => line.startsWith(section));
  const date = lines.find(line => line.startsWith('  fecha: '));
  const oldReader = lines.filter(line => line.includes('{<Edicion ') && line.includes(today));
  const catalog = lines.find(line => line.startsWith('  historico: ['));
  if (!checkpoint || !priorPiece || !date || !catalog || oldReader.length !== 1 || !source.includes('coleccion.current={...coleccion.current,')) throw Error('Plantilla Taller no reconocida');
  const previous = fields(checkpoint);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || fields(date) !== previous.fecha || day < previous.fecha) throw Error('Fecha editorial incoherente');
  const data = bookmarkEdition(rows, null, source, day, previous.archivo);
  if (day === previous.fecha || rows.length === previous.hasta) return null;
  const ids = rows.slice(previous.hasta).map(row => row.id);
  if (entries.length !== ids.length || entries.some((entry, i) => entry.id !== ids[i])) throw Error('Lote sin cobertura revisada completa');
  const oldLinks = JSON.parse(priorPiece.trim().slice(0, -1)).enlaces;
  const archive = {tema:'Guardados', fichas:oldLinks.filter(l => idOf(l.url)).map(l => ({id:idOf(l.url),titulo:l.titulo,original:l.url,...(l.ficha && {ficha:l.ficha}),...(l.resumen && {resumen:l.resumen}),fecha:previous.fecha}))};
  const line = oldReader[0];
  if (!line.includes(' menu={') || !line.includes(' coleccion={coleccion}') || !source.slice(source.indexOf(line)).includes('\n    </Edicion>}')) throw Error('Lector del Taller no reconocido');
  const menu = entries.map(({title, art, topic}) => [title, art, topic]);
  const heading = line.slice(0, line.indexOf(' menu={')) + ' menu={' + q(menu) + '}' + line.slice(line.indexOf(' coleccion={coleccion}'));
  const present = entries.map(e => {
    if (!e.title?.trim() || !e.topic?.trim() || !['marsh','kelsier','vin'].includes(e.art) || !e.paragraphs?.length || !e.paragraphs.every(p => typeof p === 'string' && p.trim()) || !e.links?.length) throw Error('Lectura editorial incompleta');
    const links = [[`https://x.com/i/status/${e.id}`, 'Guardado original'], ...e.links];
    if (links.some(([href,label]) => !/^https:\/\/\S+$/.test(href) || !label?.trim())) throw Error('Enlace editorial inválido');
    return '      <h3>{'+q(e.title)+'}</h3>'+e.paragraphs.map(p=>'<p>{'+q(p)+'}</p>').join('')+'<p><span>Fuentes: </span>'+links.map(([href,label])=>'<TextLink href={'+q(href)+'}>{'+q(label)+'}</TextLink>').join('<span> · </span>')+'</p>';
  }).join('\n');
  const piece = JSON.parse(data.pieza.trim().slice(0, -1));
  piece.texto = 'Guardados con lectura revisada en esta tirada.';
  entries.forEach((e, i) => Object.assign(piece.enlaces[i], {titulo:e.title,resumen:e.paragraphs[0]}));
  const anchor = 'ed:anteriores[id]??(hoy?edicion.fecha:\'\')';
  const edits = [
    {find:date,replace:'  fecha: '+q(day)+','},
    {find:'  etiqueta: '+q('Edición · '+previous.fecha)+',',replace:'  etiqueta: '+q('Edición · '+day)+','},
    {find:checkpoint,replace:data.control},
    {find:priorPiece,replace:'    '+q(piece)+','},
    {find:'\n  historico: [',replace:'\n  historico: ['+q(archive)+','},
    ...(!source.includes('ed:anteriores[id]??f?.fecha??') ? [{find:anchor,replace:"ed:anteriores[id]??f?.fecha??(hoy?edicion.fecha:'')"}] : []),
    {find:line,replace:heading+'\n      <h2>{'+q('La tirada privada de Luthadel · '+day)+'}</h2><p>Estas son las lecturas revisadas de la última tanda de guardados.</p>\n'+present+'\n    </Edicion>}\n'+line.replace(today,hidden)},
  ];
  let expected = source;
  for (const {find,replace} of edits) {
    if (expected.split(find).length !== 2) throw Error('Ancla nativa no única');
    expected = expected.replace(find, () => replace);
  }
  const args = {pageId,edits};
  return {date:day,baseVersion:version,baseSha:sha(source.trimEnd()),expectedSha:sha(expected.trimEnd()),source:expected,args};
}

export function serializePacket(packet) {
  const text=JSON.stringify(packet,null,2);
  // read_file pages by line and counts the escaped JSON response, not the raw file.
  if(Buffer.byteLength(text)>32000 || text.split('\n').some(line=>JSON.stringify(line).length>11000))throw Error('Edición supera el límite de lectura nativa');
  return text;
}
