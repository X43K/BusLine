/* Acceso a datos con prioridad offline: todo lo descargado queda en Cache Storage. */

const DATA_CACHE = 'busline-data-v1';

function appBase() {
  return new URL('.', document.baseURI);
}

function remoteBase(config) {
  if (!config.remoteBase) return appBase();
  return new URL(config.remoteBase, document.baseURI);
}

function localUrl(rel) {
  return new URL(rel, appBase()).href;
}

function remoteUrl(rel, config) {
  return new URL(rel, remoteBase(config)).href;
}

function normalized(url) {
  return new URL(url, document.baseURI).href;
}

async function openDataCache() {
  if (!('caches' in window)) return null;
  return caches.open(DATA_CACHE);
}

async function cachePut(url, response) {
  const cache = await openDataCache();
  if (!cache) return;
  await cache.put(normalized(url), response.clone());
}

async function cacheGet(url) {
  const cache = await openDataCache();
  if (!cache) return null;
  return (await cache.match(normalized(url))) || null;
}

async function readCachedJSON(url) {
  const res = await cacheGet(url);
  if (!res) return null;
  try { return await res.json(); } catch { return null; }
}

async function readCachedText(url) {
  const res = await cacheGet(url);
  if (!res) return null;
  return res.text();
}

async function readCachedBlob(url) {
  const res = await cacheGet(url);
  if (!res) return null;
  return res.blob();
}

async function fetchText(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} al descargar ${url}`);
  return res.text();
}

async function fetchJSON(url) {
  return JSON.parse(await fetchText(url));
}

/* Devuelve el manifest cacheado (o el incluido en la app) sin usar la red. */
async function readManifestLocal(config) {
  return (await readCachedJSON(remoteUrl('data/manifest.json', config))) ||
    (await readCachedJSON(localUrl('data/manifest.json'))) ||
    await safeFetchJSON(localUrl('data/manifest.json')) ||
    await safeFetchJSON(remoteUrl('data/manifest.json', config));
}

async function safeFetchJSON(url) {
  try { return await fetchJSON(url); } catch { return null; }
}

/* Texto de un KML: primero cache remoto, luego cache local, luego archivo incluido. */
async function readRouteText(rel, config) {
  const cachedRemote = await readCachedText(remoteUrl(rel, config));
  if (cachedRemote) return cachedRemote;
  const cachedLocal = await readCachedText(localUrl(rel));
  if (cachedLocal) return cachedLocal;
  try {
    const text = await fetchText(localUrl(rel));
    await cachePut(localUrl(rel), new Response(text, { headers: { 'Content-Type': 'application/xml' } }));
    return text;
  } catch { /* seguimos con el remoto */ }
  const text = await fetchText(remoteUrl(rel, config));
  await cachePut(remoteUrl(rel, config), new Response(text, { headers: { 'Content-Type': 'application/xml' } }));
  return text;
}

async function sha256(text) {
  if (!window.crypto || !crypto.subtle) return null;
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const PHOTO_INDEX_KEY = () => localUrl('data/photo-index.json');

async function readPhotoIndex() {
  return (await readCachedJSON(PHOTO_INDEX_KEY())) || {};
}

async function writePhotoIndex(index) {
  const body = JSON.stringify(index);
  await cachePut(PHOTO_INDEX_KEY(), new Response(body, { headers: { 'Content-Type': 'application/json' } }));
}

function photoCandidates(line, num, config) {
  return (config.photoExtensions || ['webp']).map((ext) => `${line.folder}/${num}.${ext}`);
}

/* Descarga el manifest, los KML cambiados, avisos y las fotos nuevas. */
async function updateData(config) {
  let manifest;
  try {
    manifest = await fetchJSON(remoteUrl('data/manifest.json', config));
  } catch {
    return { ok: false, message: 'Sin conexión con el servidor de datos' };
  }

  const previous = (await readCachedJSON(remoteUrl('data/manifest.json', config))) || {};
  const changed = [];
  let downloaded = 0;
  let photos = 0;
  const warnings = [];

  for (const line of manifest.lines || []) {
    const oldLine = (previous.lines || []).find((l) => l.id === line.id);
    for (const route of line.routes || []) {
      const oldRoute = (oldLine?.routes || []).find((r) => r.id === route.id);
      const url = remoteUrl(`${line.folder}/${route.file}`, config);
      const alreadyCached = await cacheGet(url);
      if (oldRoute?.sha256 === route.sha256 && alreadyCached) continue;
      try {
        const text = await fetchText(url);
        const hash = await sha256(text);
        if (hash && route.sha256 && hash !== route.sha256) {
          warnings.push(`Hash de ${route.file} no coincide con el manifest`);
        }
        await cachePut(url, new Response(text, { headers: { 'Content-Type': 'application/xml' } }));
        downloaded++;
        changed.push({ line, route, text });
      } catch (err) {
        warnings.push(`No se pudo descargar ${route.file}`);
      }
    }
  }

  const notices = manifest.notices;
  if (notices) {
    const noticesUrl = remoteUrl(notices.file, config);
    const oldNotices = (previous.notices || {});
    if (oldNotices.version !== notices.version || !(await cacheGet(noticesUrl))) {
      try {
        const body = await fetchText(noticesUrl);
        await cachePut(noticesUrl, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
        downloaded++;
      } catch { warnings.push('No se pudieron descargar los avisos'); }
    }
  }

  const photoIndex = await readPhotoIndex();
  const parsedCache = new Map();
  for (const line of manifest.lines || []) {
    for (const item of changed.filter((c) => c.line.id === line.id)) {
      try { parsedCache.set(item.route.id, parseKml(item.text).stops); } catch { /* ignorar */ }
    }
    for (const route of line.routes || []) {
      let stops = parsedCache.get(route.id);
      if (!stops) {
        const rel = `${line.folder}/${route.file}`;
        const kmlText = await readCachedText(remoteUrl(rel, config)) || await readCachedText(localUrl(rel));
        if (kmlText) { try { stops = parseKml(kmlText).stops; } catch { /* ignorar */ } }
      }
      for (const stop of stops || []) {
        if (!stop.num) continue;
        const key = `${line.id}/${stop.num}`;
        if (photoIndex[key] && await cacheGet(photoIndex[key])) continue;
        for (const rel of photoCandidates(line, stop.num, config)) {
          const url = remoteUrl(rel, config);
          try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) continue;
            const blob = await res.blob();
            await cachePut(url, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/webp' } }));
            photoIndex[key] = url;
            photos++;
            break;
          } catch { /* probar siguiente extensión */ }
        }
      }
    }
  }
  await writePhotoIndex(photoIndex);

  await cachePut(remoteUrl('data/manifest.json', config), new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } }));
  await cachePut(localUrl('data/manifest.json'), new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } }));

  return {
    ok: true,
    downloaded,
    photos,
    warnings,
    changed: changed.length > 0,
    manifest,
  };
}

/* Foto de una parada, ya esté cacheada o haya que buscarla en la carpeta de la línea. */
async function getStopPhoto(lineId, num, manifest, config) {
  if (!num) return null;
  const line = (manifest.lines || []).find((l) => l.id === lineId);
  if (!line) return null;
  const index = await readPhotoIndex();
  const key = `${lineId}/${num}`;
  if (index[key]) {
    const blob = await readCachedBlob(index[key]);
    if (blob) return blob;
  }
  for (const rel of photoCandidates(line, num, config)) {
    for (const url of [remoteUrl(rel, config), localUrl(rel)]) {
      const blob = await readCachedBlob(url);
      if (blob) {
        index[key] = url;
        await writePhotoIndex(index);
        return blob;
      }
    }
  }
  if (!navigator.onLine) return null;
  for (const rel of photoCandidates(line, num, config)) {
    for (const url of [remoteUrl(rel, config), localUrl(rel)]) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const blob = await res.blob();
        await cachePut(url, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/webp' } }));
        index[key] = url;
        await writePhotoIndex(index);
        return blob;
      } catch { /* siguiente */ }
    }
  }
  return null;
}

async function readNotices(manifest, config) {
  if (!manifest?.notices) return [];
  const url = remoteUrl(manifest.notices.file, config);
  const text = await readCachedText(url) || await readCachedText(localUrl(manifest.notices.file));
  if (text) { try { return JSON.parse(text); } catch { return []; } }
  try { return await fetchJSON(localUrl(manifest.notices.file)); } catch { return []; }
}
