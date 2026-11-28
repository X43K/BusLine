/* Parser de KML independiente de namespaces (KML 2.2 y gx:Track). */

function parseStopName(raw) {
  const full = String(raw || '').trim();
  const match = /^([A-Za-z0-9]+)\s*[-–—:]\s*(.+)$/.exec(full);
  if (match) {
    const code = match[1];
    const isAlert = /^aa\d*$/i.test(code);
    return {
      num: code,
      label: match[2].trim(),
      full,
      kind: isAlert ? 'alert' : 'stop',
    };
  }
  return { num: '', label: full, full, kind: 'stop' };
}

function parseKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('El KML no es un XML válido');
  }

  const documentNameEl = doc.getElementsByTagNameNS('*', 'name')[0];
  const documentName = documentNameEl ? documentNameEl.textContent.trim() : '';

  const stops = [];
  for (const pm of Array.from(doc.getElementsByTagNameNS('*', 'Placemark'))) {
    const point = Array.from(pm.children).find((el) => el.localName === 'Point');
    if (!point) continue;
    const coordEl = Array.from(point.children).find((el) => el.localName === 'coordinates');
    if (!coordEl) continue;
    const parts = coordEl.textContent.trim().split(/[\s,]+/);
    if (parts.length < 2) continue;
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const nameEl = Array.from(pm.children).find((el) => el.localName === 'name');
    const info = parseStopName(nameEl ? nameEl.textContent : '');
    stops.push({
      num: info.num,
      name: info.label,
      label: info.label,
      fullName: info.full,
      kind: info.kind,
      lat,
      lon,
    });
  }

  const path = [];
  for (const coord of Array.from(doc.getElementsByTagNameNS('*', 'coord'))) {
    const parts = coord.textContent.trim().split(/[\s,]+/);
    if (parts.length < 2) continue;
    const lon = Number(parts[0]);
    const lat = Number(parts[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) path.push([lat, lon]);
  }
  if (!path.length) {
    for (const line of Array.from(doc.getElementsByTagNameNS('*', 'LineString'))) {
      const coordEl = Array.from(line.children).find((el) => el.localName === 'coordinates');
      if (!coordEl) continue;
      for (const pair of coordEl.textContent.trim().split(/\s+/)) {
        const parts = pair.split(',');
        if (parts.length < 2) continue;
        const lon = Number(parts[0]);
        const lat = Number(parts[1]);
        if (Number.isFinite(lat) && Number.isFinite(lon)) path.push([lat, lon]);
      }
    }
  }

  return { documentName, stops, path };
}

function routeNameFromKml(kmlName) {
  return kmlName.replace(/^\d+\s*[A-Za-z]?\s*/, '').replace(/\s+-\s+/, ' → ').trim() || kmlName;
}
