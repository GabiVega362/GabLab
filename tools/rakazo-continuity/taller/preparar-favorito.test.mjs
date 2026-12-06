import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { favoritosPendientes, prepararFavorito, renderFavorito } from './preparar-favorito.mjs';

const id = '100000000001', other = '100000000002';

test('la selección solo devuelve favoritos activos aún no publicados', () => {
  const published = new Set([id]);
  assert.deepEqual(favoritosPendientes({}, published), []);
  assert.deepEqual(favoritosPendientes({ 'taller.favoritos': [id, other, other] }, published), [other]);
  assert.deepEqual(favoritosPendientes({ 'taller.favoritos': [id] }, published), []);
  assert.throws(() => favoritosPendientes({ 'taller.favoritos': [42] }, published), /inválido/);
});

test('intercala las figuras en sus apartados y rechaza referencias incoherentes', () => {
  const sections = [['Primera idea', ['Texto de prueba'], [[2, 'Diagrama']]], ['Segunda idea', ['Otro texto'], [[1, 'Captura']]]];
  const source = renderFavorito(id, 'Título de prueba', 2, ['https://example.test/lectura'], sections);
  assert.match(source, /Primera idea[\s\S]*image:figura-2[\s\S]*Segunda idea[\s\S]*image:figura-1/);
  assert.equal((source.match(/<Pasaje figures=/g) ?? []).length, 2);
  assert.throws(() => renderFavorito(id, 'Título de prueba', 1, [], sections), /no coinciden/);
});

test('prepara la última lectura con fuentes y una figura íntegra', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'favorito-test-'));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const ruta = `fuentes/${id}/x-media-3_123-fixture.jpg`;
  await fs.mkdir(path.dirname(path.join(root, ruta)), { recursive: true });
  const image = Buffer.from([255, 216, 255, 224, 1, 2, 3, 4]);
  await fs.writeFile(path.join(root, ruta), image);
  const url = `https://x.com/demo/status/${id}`;
  const article = 'https://x.com/i/article/100000000003';
  const item = { ficha: `fichas/${id}.md`, estado: 'COMPLETA', url };
  const entry = { ruta, url: 'https://example.com/image.jpg', sha256: createHash('sha256').update(image).digest('hex') };
  const reading = { id, estado: 'COMPLETA', original: { url }, fuentes: [{ url: article }, { url: 'javascript:alert(1)' }], imagenes: { estado: 'archivadas', archivos: [entry] } };
  const ficha = '# Guardado 100000000001\n\n# Análisis sustituido\n\nANTIGUO\n\n# Título final\r\n\r\nDetalle sobre el post original.\n\n- `3_123`: Figura descriptiva\n\nProcedencia: /data/private\n\nTexto literal: <script>.';
  const packet = await prepararFavorito(root, id, item, reading, ficha);
  assert.equal(packet.title, 'Título final');
  assert.match(packet.source, /<FolioPrivado title=\{"Título final"\}>/);
  assert.match(packet.source, /Favoritos \/ Lectura guardada/);
  assert.doesNotMatch(packet.source, /image:alba-refugio/);
  assert.match(packet.source, /Detalle sobre el post original/);
  assert.match(packet.source, /x\.com\/i\/article\/100000000003/);
  assert.match(packet.source, /src="image:figura-1" alt=\{"Figura descriptiva"\}/);
  assert.match(packet.source, /\\u003cscript>/);
  assert.doesNotMatch(packet.source, /<script>|ANTIGUO|javascript:|fuentes\/100000000001|3_123|Procedencia|Figuras archivadas/);
  assert.deepEqual(packet.images[0].bytes, image);
  await fs.writeFile(path.join(root, ruta), Buffer.concat([image, Buffer.from('alterada')]));
  await assert.rejects(prepararFavorito(root, id, item, reading, ficha), /SHA-256/);
});
