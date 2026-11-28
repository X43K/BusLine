/* BusLine: interfaz, mapa y seguimiento GPS. */

const DEFAULT_CONFIG = {
  remoteBase: '',
  authBase: '',
  photoRadiusMeters: 150,
  arrivalRadiusMeters: 40,
  photoExtensions: ['webp'],
  checkUpdatesOnStart: true,
  mapMaxNativeZoom: 15,
};

const state = {
  config: DEFAULT_CONFIG,
  manifest: null,
  lineId: null,
  routeId: null,
  kml: null,
  map: null,
  routeLayer: null,
  busMarker: null,
  gpsHandle: null,
  gpsNative: false,
  guideIndex: -1,
  lastPos: null,
  photoAttempted: {},
  installPrompt: null,
  lastPhotoKey: '',
  lastPhotoAt: 0,
  photoObjectUrl: null,
  photoTimer: null,
  showAllStops: false,
};

const $ = (id) => document.getElementById(id);

/* Cada usuario retoma su propia línea, sentido y parada en este móvil. */
const PROGRESS_KEY = 'busline-progress';
let progressUser = null;
let pendingGuideIndex = -1;

function readProgress() {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}'); } catch { return {}; }
}

function saveProgressFor(username) {
  if (!username) return;
  const all = readProgress();
  all[username] = { lineId: state.lineId, routeId: state.routeId, guideIndex: state.guideIndex };
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(all)); } catch { /* almacenamiento lleno */ }
}

function saveMyProgress() {
  saveProgressFor(Auth.profile?.username);
}

function restoreMyProgress(force = false) {
  const username = Auth.profile?.username || null;
  const changed = force || username !== progressUser;
  progressUser = username;
  if (!changed || !username || !state.manifest) return false;
  const saved = readProgress()[username];
  if (!saved) return false;
  if (saved.lineId && (state.manifest.lines || []).some((l) => l.id === saved.lineId)) {
    state.lineId = saved.lineId;
  }
  populateLines();
  if (saved.routeId && (currentLine()?.routes || []).some((r) => r.id === saved.routeId)) {
    state.routeId = saved.routeId;
    populateRoutes();
  }
  pendingGuideIndex = Number.isInteger(saved.guideIndex) ? saved.guideIndex : -1;
  return true;
}

function applyPendingGuide() {
  if (pendingGuideIndex < 0) return;
  const index = pendingGuideIndex;
  pendingGuideIndex = -1;
  const stops = state.kml?.stops || [];
  if (!stops.length) return;
  state.guideIndex = Math.min(index, stops.length - 1);
  highlightStop(state.guideIndex);
  saveMyProgress();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3800);
}

function setStatus(message) {
  $('status').textContent = message;
}

async function loadConfig() {
  try {
    const res = await fetch('config.json', { cache: 'no-store' });
    if (res.ok) return { ...DEFAULT_CONFIG, ...(await res.json()) };
  } catch { /* usamos valores por defecto */ }
  return { ...DEFAULT_CONFIG };
}

function currentLine() {
  return (state.manifest?.lines || []).find((l) => l.id === state.lineId) || null;
}

function currentRoute() {
  return currentLine()?.routes.find((r) => r.id === state.routeId) || null;
}

function initMap() {
  state.map = L.map('map', { zoomControl: true }).setView([42.94, -8.47], 13);
  L.tileLayer('tiles/{z}/{x}/{y}.png', {
    maxNativeZoom: state.config.mapMaxNativeZoom,
    maxZoom: 17,
    attribution: 'Tiles © Esri · © OpenStreetMap contributors',
    crossOrigin: true,
  }).addTo(state.map);
  state.routeLayer = L.layerGroup().addTo(state.map);
}

function refreshLineLabels() {
  const compact = matchMedia('(max-width: 780px)').matches;
  document.querySelectorAll('#lineSelect option').forEach((option) => {
    const full = option.dataset.full || option.textContent;
    option.dataset.full = full;
    option.textContent = compact ? full.replace(/^Línea\s+/i, 'L ') : full;
  });
}

function populateLines() {
  const lineSelect = $('lineSelect');
  lineSelect.innerHTML = '';
  for (const line of state.manifest.lines || []) {
    const option = document.createElement('option');
    option.value = line.id;
    option.dataset.full = line.name || line.id;
    option.textContent = option.dataset.full;
    lineSelect.appendChild(option);
  }
  if (!state.lineId && state.manifest.lines?.length) {
    state.lineId = state.manifest.lines[0].id;
  }
  lineSelect.value = state.lineId;
  refreshLineLabels();
  populateRoutes();
}

function populateRoutes() {
  const select = $('routeSelect');
  select.innerHTML = '';
  const line = currentLine();
  if (!line) return;
  for (const route of line.routes || []) {
    const option = document.createElement('option');
    option.value = route.id;
    option.textContent = route.name || route.id;
    select.appendChild(option);
  }
  if (!line.routes.some((r) => r.id === state.routeId)) {
    state.routeId = line.routes[0]?.id || null;
  }
  select.value = state.routeId;
}

function resetGuide() {
  state.guideIndex = -1;
  state.lastPos = null;
  state.photoAttempted = {};
  state.lastPhotoKey = '';
  state.lastPhotoAt = 0;
}

function resetBusPosition() {
  if (state.busMarker) {
    state.map.removeLayer(state.busMarker);
    state.busMarker = null;
  }
  resetGuide();
  $('gpsInfo').hidden = true;
}

async function loadRoute() {
  const line = currentLine();
  const route = currentRoute();
  if (!line || !route) return;
  setStatus(`Cargando ${route.name}…`);
  try {
    const rel = `${line.folder}/${route.file}`;
    const text = await readRouteText(rel, state.config);
    state.kml = parseKml(text);
    drawRoute(route);
    renderStops();
    setStatus('Listo · datos disponibles sin conexión');
  } catch (err) {
    setStatus('Error al cargar la ruta');
    toast(err.message || 'No se pudo cargar el KML');
  }
}

function drawRoute(route) {
  state.routeLayer.clearLayers();
  resetBusPosition();
  const { path, stops } = state.kml;
  if (path.length) {
    L.polyline(path, { color: '#0b5fff', weight: 5, opacity: .85 }).addTo(state.routeLayer);
  }
  stops.forEach((stop, index) => {
    const isAlert = stop.kind === 'alert';
    const label = isAlert ? '⚠' : (stop.num || String(index + 1));
    const icon = L.divIcon({
      className: 'busline-div-icon',
      html: `<div class="stop-marker${isAlert ? ' alert' : ''}"><span>${escapeHtml(label)}</span></div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
    const marker = L.marker([stop.lat, stop.lon], { icon, title: stop.fullName }).addTo(state.routeLayer);
    marker.bindPopup(isAlert
      ? `<strong>AVISO: ${escapeHtml(stop.label)}</strong>`
      : `<strong>${escapeHtml(stop.fullName)}</strong>`);
    marker.on('click', () => highlightStop(index));
  });
  $('routeTitle').textContent = route.name || state.kml.documentName;
  $('stopCount').textContent = `${stops.length} paradas`;
  fitRoute();
}

function fitRoute() {
  const points = [...(state.kml?.path || []), ...(state.kml?.stops || []).map((s) => [s.lat, s.lon])];
  if (!points.length) return;
  state.map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15 });
}

function renderStops() {
  const list = $('stopList');
  list.innerHTML = '';
  (state.kml?.stops || []).forEach((stop, index) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stop-item';
    btn.dataset.index = String(index);
    const isAlert = stop.kind === 'alert';
    const badge = isAlert ? 'AVISO' : (stop.num || String(index + 1));
    btn.innerHTML = `<span class="stop-num${isAlert ? ' alert' : (stop.num ? '' : ' empty')}">${escapeHtml(badge)}</span><span class="stop-name">${escapeHtml(isAlert ? stop.label : stop.name)}</span>`;
    btn.addEventListener('click', () => {
      highlightStop(index);
      state.map.setView([stop.lat, stop.lon], Math.max(state.map.getZoom(), 15));
      state.routeLayer.eachLayer((layer) => {
        if (layer.getLatLng && layer.getLatLng().lat === stop.lat && layer.getLatLng().lng === stop.lon) {
          layer.openPopup();
        }
      });
    });
    li.appendChild(btn);
    list.appendChild(li);
  });
  showCompactStops();
}

/* En móvil solo se muestran la parada actual y la siguiente para no tapar el mapa. */
function syncMobileLayout() {
  const panel = $('panel');
  if (!panel) return;
  document.documentElement.style.setProperty('--panel-h', `${Math.ceil(panel.getBoundingClientRect().height)}px`);
}

function showCompactStops() {
  const list = $('stopList');
  if (!list) return;
  const showAll = state.showAllStops || !matchMedia('(max-width: 780px)').matches;
  const start = Math.max(0, state.guideIndex);
  list.querySelectorAll('.stop-item').forEach((el, index) => {
    const row = el.parentElement || el;
    row.classList.toggle('compact-hidden', !showAll && (index < start || index > start + 1));
  });
  const button = $('showAllStopsBtn');
  if (button) button.textContent = state.showAllStops ? 'Ver próximas' : 'Ver todas';
  syncMobileLayout();
}

function highlightStop(index) {
  document.querySelectorAll('.stop-item').forEach((el) => el.classList.toggle('active', Number(el.dataset.index) === index));
  showCompactStops();
}

async function renderNotices() {
  const notices = await readNotices(state.manifest, state.config);
  const list = $('noticeList');
  list.innerHTML = '';
  const visible = notices.filter((n) => !n.line || n.line === state.lineId);
  if (!visible.length) {
    list.innerHTML = '<p class="notice">No hay avisos para esta línea.</p>';
    return;
  }
  for (const notice of visible) {
    const article = document.createElement('article');
    article.className = 'notice';
    article.innerHTML = `<h3>${escapeHtml(notice.title || 'Aviso')}</h3><p>${escapeHtml(notice.body || '')}</p>${notice.date ? `<time>${escapeHtml(notice.date)}</time>` : ''}`;
    list.appendChild(article);
  }
}

async function runUpdate() {
  const button = $('updateBtn');
  button.disabled = true;
  setStatus('Comprobando actualizaciones…');
  try {
    const result = await updateData(state.config);
    if (!result.ok) {
      toast(result.message);
    } else {
      if (result.changed) {
        pendingGuideIndex = state.guideIndex;
        state.manifest = result.manifest;
        populateLines();
        await loadRoute();
        applyPendingGuide();
        await renderNotices();
      }
      const parts = [];
      if (result.downloaded) parts.push(`${result.downloaded} archivos`);
      if (result.photos) parts.push(`${result.photos} fotos`);
      toast(parts.length ? `Descargado: ${parts.join(' y ')}` : 'Datos al día');
      if (result.warnings?.length) setStatus(`Atención: ${result.warnings[0]}`);
    }
  } catch (err) {
    toast(err.message || 'Error al actualizar');
  } finally {
    button.disabled = false;
    setStatus('Listo · datos disponibles sin conexión');
  }
}

function haversine(a, b) {
  const R = 6371000;
  const toRad = (d) => d * Math.PI / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function showPhoto(blob, point, title, isAlert) {
  if (state.photoObjectUrl) URL.revokeObjectURL(state.photoObjectUrl);
  state.photoObjectUrl = URL.createObjectURL(blob);
  $('photoImg').src = state.photoObjectUrl;
  $('photoCard').classList.toggle('alert', !!isAlert);
  $('photoTitle').textContent = title;
  $('photoNum').textContent = isAlert ? 'AVISO' : (point.num || '');
  $('photoName').textContent = isAlert ? '' : (point.name || point.fullName);
  $('photoCard').hidden = false;
  clearTimeout(state.photoTimer);
  state.photoTimer = setTimeout(hidePhoto, 25000);
}

function hidePhoto() {
  $('photoCard').hidden = true;
}

function formatDistance(meters) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

/* Guiado por orden: el objetivo es siempre la parada actual. La siguiente
   no se muestra hasta que el bus está más cerca de ella que de la parada
   intermedia que acaba de superar (-importante con paradas a <100 m). */
function advanceGuideTarget(pos) {
  const stops = state.kml?.stops || [];
  if (!stops.length) return null;
  if (state.guideIndex < 0) state.guideIndex = 0;
  let guard = 0;
  while (state.guideIndex < stops.length - 1 && guard++ < stops.length) {
    const current = stops[state.guideIndex];
    const next = stops[state.guideIndex + 1];
    const dCurrent = haversine(pos, [current.lat, current.lon]);
    const dNext = haversine(pos, [next.lat, next.lon]);
    if (dNext < dCurrent) {
      state.guideIndex++;
      saveMyProgress();
      continue;
    }
    break;
  }
  return stops[state.guideIndex];
}

function renderGuide(target, distance, total) {
  const info = $('gpsInfo');
  const isAlert = target.kind === 'alert';
  info.hidden = false;
  info.classList.toggle('alert', isAlert);
  $('guideLabel').textContent = isAlert ? 'AVISO EN LA RUTA' : 'SIGUIENTE PARADA';
  $('guideName').textContent = isAlert ? `AVISO: ${target.label}` : (target.fullName || target.name || 'Parada');
  $('guideDistance').textContent = formatDistance(distance);
  $('guideProgress').textContent = `${state.guideIndex + 1} / ${total}`;
  $('guideBarFill').style.width = `${(state.guideIndex / total) * 100}%`;
  const arrival = state.config.arrivalRadiusMeters || 40;
  const alertRadius = state.config.photoRadiusMeters || 150;
  $('guideHint').textContent = distance <= arrival
    ? (isAlert ? 'Estás en el punto del aviso' : 'Has llegado a la parada')
    : distance <= alertRadius
      ? 'Mira la foto de ayuda'
      : 'Sigue la ruta';
  highlightStop(state.guideIndex);
}

async function onPosition(position) {
  const pos = [position.coords.latitude, position.coords.longitude];
  state.lastPos = pos;
  if (!state.busMarker) {
    state.busMarker = L.marker(pos, {
      icon: L.divIcon({ className: 'busline-div-icon', html: '<div class="bus-marker">🚌</div>', iconSize: [34, 34], iconAnchor: [17, 17] }),
      zIndexOffset: 1000,
    }).addTo(state.map);
  } else {
    state.busMarker.setLatLng(pos);
  }

  const stops = state.kml?.stops || [];
  if (!stops.length) {
    const info = $('gpsInfo');
    info.hidden = false;
    info.classList.remove('alert');
    $('guideLabel').textContent = 'GUIADO GPS';
    $('guideName').textContent = 'Esta ruta no tiene paradas';
    $('guideDistance').textContent = '—';
    $('guideProgress').textContent = '0 / 0';
    $('guideBarFill').style.width = '0%';
    $('guideHint').textContent = 'Seguimiento de posición activo';
    return;
  }

  const target = advanceGuideTarget(pos);
  const distance = haversine(pos, [target.lat, target.lon]);
  renderGuide(target, distance, stops.length);

  if (!target.num) return;
  const key = `${state.lineId}/${state.routeId}/${state.guideIndex}`;
  const attempted = state.photoAttempted[key] || 0;
  if (distance > (state.config.photoRadiusMeters || 150) || Date.now() - attempted < 60000) return;
  state.photoAttempted[key] = Date.now();
  const blob = await getStopPhoto(state.lineId, target.num, state.manifest, state.config);
  if (!blob) return;
  state.lastPhotoKey = key;
  state.lastPhotoAt = Date.now();
  const isAlert = target.kind === 'alert';
  const title = isAlert ? `AVISO: ${target.label}` : (target.name || target.fullName);
  showPhoto(blob, target, title, isAlert);
}

function onGpsError(err) {
  toast(`GPS: ${err.message || 'no disponible'}`);
}

function nativeGeolocation() {
  const capacitor = window.Capacitor;
  if (capacitor?.isNativePlatform?.() && capacitor.Plugins?.Geolocation) {
    return capacitor.Plugins.Geolocation;
  }
  return null;
}

async function startGps() {
  const geo = nativeGeolocation();
  if (geo) {
    try {
      const permission = await geo.checkPermissions();
      if (permission.location !== 'granted' && permission.location !== 'limited') {
        await geo.requestPermissions();
      }
    } catch { /* el propio watchPosition pedirá permiso */ }
    state.gpsHandle = await geo.watchPosition(
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
      (position, error) => {
        if (error || !position) { onGpsError(error || {}); return; }
        onPosition({ coords: { latitude: position.coords.latitude, longitude: position.coords.longitude } });
      },
    );
    state.gpsNative = true;
  } else {
    if (!navigator.geolocation) {
      toast('Este dispositivo no ofrece geolocalización');
      return;
    }
    state.gpsHandle = navigator.geolocation.watchPosition(onPosition, onGpsError, {
      enableHighAccuracy: true,
      maximumAge: 2000,
      timeout: 15000,
    });
    state.gpsNative = false;
  }
  $('gpsBtn').textContent = 'Detener seguimiento';
  $('gpsInfo').hidden = false;
  $('gpsInfo').classList.remove('alert');
  $('guideLabel').textContent = 'GUIADO GPS';
  $('guideName').textContent = 'Preparando la ruta…';
  $('guideDistance').textContent = '—';
  $('guideHint').textContent = 'Esperando posición GPS…';
}

async function stopGps() {
  if (state.gpsHandle === null || state.gpsHandle === undefined) return;
  if (state.gpsNative) {
    try { await nativeGeolocation()?.clearWatch({ id: state.gpsHandle }); } catch { /* ignorar */ }
  } else {
    navigator.geolocation.clearWatch(state.gpsHandle);
  }
  state.gpsHandle = null;
  state.gpsNative = false;
  $('gpsBtn').textContent = 'Iniciar seguimiento';
  resetBusPosition();
}

function toggleGps() {
  if (state.gpsHandle !== null && state.gpsHandle !== undefined) {
    stopGps();
  } else {
    startGps().catch((err) => onGpsError(err));
  }
}

function applyTheme(theme) {
  document.body.classList.toggle('dark', theme === 'dark');
  $('themeBtn').textContent = theme === 'dark' ? '☀️' : '🌙';
  localStorage.setItem('busline-theme', theme);
}

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function setupInstallButton() {
  const button = $('installBtn');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) {
    button.hidden = true;
    return;
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
  });
  button.addEventListener('click', async () => {
    if (state.installPrompt) {
      state.installPrompt.prompt();
      await state.installPrompt.userChoice;
      state.installPrompt = null;
      button.hidden = true;
    } else if (isIOS()) {
      toast('En Safari: botón Compartir → Añadir a pantalla de inicio');
    } else {
      toast('En el menú del navegador elige «Instalar aplicación» o «Añadir a pantalla de inicio»');
    }
  });
}

function skipGuideStop() {
  const stops = state.kml?.stops || [];
  if (!stops.length) return;
  if (state.guideIndex < 0) state.guideIndex = 0;
  if (state.guideIndex >= stops.length - 1) {
    toast('Es la última parada de la ruta');
    return;
  }
  state.guideIndex++;
  state.photoAttempted = {};
  hidePhoto();
  const target = stops[state.guideIndex];
  const pos = state.lastPos || [target.lat, target.lon];
  renderGuide(target, haversine(pos, [target.lat, target.lon]), stops.length);
  saveMyProgress();
}

function bindEvents() {
  $('lineSelect').addEventListener('change', (e) => {
    state.lineId = e.target.value;
    state.routeId = null;
    populateRoutes();
    saveMyProgress();
    loadRoute();
    renderNotices();
  });
  $('routeSelect').addEventListener('change', (e) => {
    state.routeId = e.target.value;
    saveMyProgress();
    loadRoute();
  });
  window.addEventListener('pagehide', saveMyProgress);
  $('updateBtn').addEventListener('click', runUpdate);
  $('gpsBtn').addEventListener('click', toggleGps);
  $('fitBtn').addEventListener('click', fitRoute);
  $('guideSkipBtn').addEventListener('click', skipGuideStop);
  $('themeBtn').addEventListener('click', () => applyTheme(document.body.classList.contains('dark') ? 'light' : 'dark'));
  $('showAllStopsBtn').addEventListener('click', () => {
    state.showAllStops = !state.showAllStops;
    showCompactStops();
  });
  window.addEventListener('resize', () => { syncMobileLayout(); refreshLineLabels(); });
  $('photoClose').addEventListener('click', hidePhoto);
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  });
  bindAuthEvents();
}

async function init() {
  state.config = await loadConfig();
  await Auth.init(state.config, applyAuthUI);
  applyTheme(localStorage.getItem('busline-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  initMap();
  bindEvents();
  setupInstallButton();
  state.manifest = await readManifestLocal(state.config);
  if (!state.manifest) {
    setStatus('No se pudo leer el manifest de datos');
    return;
  }
  populateLines();
  const restored = restoreMyProgress(true);
  await Promise.all([loadRoute(), renderNotices()]);
  if (restored) applyPendingGuide();
  if (state.config.checkUpdatesOnStart && navigator.onLine) runUpdate();
}

init();
