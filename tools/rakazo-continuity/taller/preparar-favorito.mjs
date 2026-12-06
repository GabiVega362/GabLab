import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { verifyImageArchive } from '../supervisor.mjs';
import { folioPrivado } from './folio-privado.mjs';

const postId = /^\d{10,25}$/;
const literal = value => JSON.stringify(value).replaceAll('<', '\\u003c');

export function favoritosPendientes(state, published) {
  const ids = state?.['taller.favoritos'] ?? [];
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !postId.test(id))) {
    throw Error('Estado de favoritos inválido');
  }
  return [...new Set(ids)].filter(id => !published.has(id));
}

function https(value) {
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href;
  } catch { /* No public source URL. */ }
  return null;
}

export async function prepararFavorito(knowledge, id, item, reading, ficha) {
  if (!postId.test(id) || item?.ficha !== `fichas/${id}.md` || reading?.id !== id ||
      item.estado !== reading.estado || !['COMPLETA', 'PARCIAL'].includes(reading.estado)) {
    throw Error('Falta una ficha documental coherente para el favorito');
  }
  const original = https(item.url);
  if (!original) throw Error('Falta el enlace original');
  // Use the analyst's extended reading, not the card blurb or the ingestion preamble.
  const heading = [...ficha.matchAll(/^# (?!Guardado\b)([^\r\n]+)$/gm)].at(-1);
  if (!heading) throw Error('No se encuentra el análisis extendido');
  const title = heading[1].trim();
  if (!title || title.length > 200) throw Error('Título no válido para una Page');
  const contextual = ficha.slice(heading.index + heading[0].length).trim();
  const lines = contextual.split(/\r?\n/);

  const archived = reading.imagenes;
  if (!Array.isArray(archived?.archivos) || !['archivadas', 'no_aplica', 'faltan'].includes(archived.estado) ||
      archived.estado === 'archivadas' && !archived.archivos.length || archived.estado === 'no_aplica' && archived.archivos.length) {
    throw Error('No consta la cobertura de las figuras');
  }
  await verifyImageArchive(knowledge, id, archived);
  const figures = archived.archivos.filter(entry => !/\.pdf$/i.test(entry.ruta));
  if (figures.length > 24) throw Error('El favorito excede el máximo nativo de 24 imágenes');
  const images = await Promise.all(figures.map(async ({ ruta, sha256 }, i) => {
    const bytes = await fs.readFile(path.join(knowledge, ruta));
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('La figura cambió al preparar la Page');
    const mediaKey = /x-media-(\d+_\d+)-/.exec(path.basename(ruta))?.[1];
    const caption = clean(lines.find(line => line.startsWith('- `' + mediaKey + '`:'))?.split('`: ')[1] ?? '');
    return { name: `figura-${i + 1}`, mediaKey, caption, bytes, sha256 };
  }));
  const sources = [...new Set([original, https(reading.original?.url), ...reading.fuentes.map(f => https(f.url)),
    ...archived.archivos.filter(e => /\.pdf$/i.test(e.ruta)).map(e => https(e.url))].filter(Boolean))];
  const sections = [['Qué aporta este guardado', [], []]];
  const placed = new Set();
  let section = sections[0], skip = false;
  for (const raw of lines) {
    const line = raw.trim();
    const key = /^-\s+`(\d+_\d+)`\s*:/.exec(line)?.[1];
    if (key) {
      const i = images.findIndex(image => image.mediaKey === key);
      if (i !== -1 && !placed.has(i) && images[i].caption) {
        section[2].push([i + 1, images[i].caption]); placed.add(i);
      }
      continue;
    }
    const heading = /^(?:#{1,6}\s+)?(Conclusión|Para ti|Recomendación|Límite|Fuentes|Qué comprobé|Qué se sostiene|Dictamen actualizado[^:]*|Historial[^:]*|Evidencia e historial)\s*(?::\s*(.*))?$/i.exec(line)
      ?? /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      skip = /^(?:Fuentes|Historial|Dictamen|Evidencia e historial|Guardado\b)/i.test(heading[1]);
      if (!skip) { section = [clean(heading[1]), [], []]; sections.push(section); }
      if (skip || !heading[2]) continue;
    }
    const prose = clean(heading?.[2] ?? line);
    if (!skip && prose) section[1].push(prose);
  }
  images.forEach((image, i) => {
    if (!placed.has(i)) sections[0][2].push([i + 1, image.caption || 'Imagen que acompaña a la publicación original.']);
  });
  if (!sections.some(section => section[1].length)) throw Error('El análisis no tiene contenido publicable');
  const source = renderFavorito(id, title, images.length, sources, sections.filter(s => s[1].length || s[2].length), archived.estado === 'faltan');
  return { id, title, source, images };
}

function clean(line) {
  if (/^(?:Estado (?:actual|previo)|Pendiente para el controlador|Post y expansiones|Procedencia)\b/i.test(line) ||
      /\b(?:fuentes|lotes|posts|fichas)\/\d|\/(?:mnt|data|home)\/|\b(?:manifest\.json|files:\s*\[)|\b\d+_\d+\b|\b[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\b|\b[a-f\d]{64}\b/i.test(line)) return '';
  return line.replace(/^[-*]\s+/, '').replace(/`([^`]+)`|\*\*([^*]+)\*\*/g, '$1$2').trim();
}

function sourceLabel(url, i) {
  const {hostname,pathname} = new URL(url);
  if (i === 0) return 'Guardado original en X';
  if (/^\/i\/article\//.test(pathname)) return 'Artículo original en X';
  const title = pathname.split('/').filter(Boolean).at(-1)?.replace(/[-_]/g, ' ');
  return `${hostname.replace(/^www\./, '')}${title && !/^\d+$/.test(title) ? ' · ' + title : ''}`;
}

export function renderFavorito(id, title, imageCount, sources, sections, missing = false) {
  const names = sections.flatMap(([, , figures = []]) => figures.map(([index]) => index)).sort((a,b) => a-b);
  if (names.length !== imageCount || names.some((n,i) => n !== i+1) || !sections.length) throw Error('Maqueta y figuras no coinciden');
  const source = folioPrivado(`// gablab-favorito:${id}
export default function Favorite() {
  return <Page title={${literal(title)}} lang="es" width="wide">
${sections.map(([heading, paragraphs, figures = []]) => {
  const copy = paragraphs.map(p => `<Parrafo>{${literal(p)}}</Parrafo>`).join('\n');
  const media = figures.map(([index, caption]) => `<Grabado src="image:figura-${index}" alt={${literal(caption)}} caption={${literal(caption)}}/>`).join('\n');
  return `    <Section heading={${literal(heading)}}>\n${media && copy ? `<Pasaje figures={<>${media}</>}>${copy}</Pasaje>` : copy || media}\n    </Section>`;
}).join('\n')}
    <Section heading="Fuentes">
${missing ? '      <Text>La publicación original conserva medios que no se han podido verificar aquí.</Text>' : ''}
${sources.filter(url => !/^https:\/\/pbs\.twimg\.com\//.test(url)).map((url,i) => `      <Text><TextLink href={${literal(url)}}>{${literal(sourceLabel(url,i))}}</TextLink></Text>`).join('\n')}
    </Section>
  </Page>;
}
`);
  if (Buffer.byteLength(source) > 256 * 1024) throw Error('La ficha excede el tamaño de una Page nativa');
  return source;
}
