/* Acceso de BusLine usando data/users.json como archivo compartido.
 * Cada usuario se guarda con un hash del nombre (nunca el nombre en texto),
 * `active`: 1 = activo, 0 = bloqueado, y `failed`: intentos fallidos.
 * El administrador guarda los nombres reales aparte, solo en su móvil.
 *
 * AVISO: separa perfiles y oculta nombres, pero no es seguridad real:
 * GitHub Pages es público y cualquiera puede descargar users.json. */

const USERS_URL = () => new URL('data/users.json', document.baseURI).href;
const SESSION_KEY = 'busline-session';
const OVERRIDE_KEY = 'busline-users-override';
const LABELS_KEY = 'busline-user-labels';
const ACTIVITY_KEY = 'busline-user-activity';
const REMOTE_KEY = 'busline-user-remote';
const MAX_FAILED_LOGINS = 3;

function authB64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function authFromB64url(value) {
  let text = String(value).replace(/-/g, '+').replace(/_/g, '/');
  while (text.length % 4) text += '=';
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function authRandom(bytesLength) {
  return crypto.getRandomValues(new Uint8Array(bytesLength));
}

async function authNameId(name) {
  const bytes = new TextEncoder().encode(String(name || '').trim().toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `u${hex.slice(0, 16)}`;
}

function authLooksLikeId(value) {
  return /^u[0-9a-f]{16}$/i.test(String(value || ''));
}

const Auth = {
  users: { version: 1, users: [] },
  override: null,
  labels: {},
  activity: {},
  remote: {},
  session: null,
  profile: null,
  pending: false,
  onChange: () => {},

  configured() {
    return true;
  },

  loggedIn() {
    return !!this.session;
  },

  isAdmin() {
    return this.profile && this.profile.role === 'admin';
  },

  async init(config, onChange) {
    this.onChange = onChange || (() => {});
    try { this.override = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || 'null'); } catch { this.override = null; }
    try { this.labels = JSON.parse(localStorage.getItem(LABELS_KEY) || '{}') || {}; } catch { this.labels = {}; }
    try { this.activity = JSON.parse(localStorage.getItem(ACTIVITY_KEY) || '{}') || {}; } catch { this.activity = {}; }
    try { this.remote = JSON.parse(localStorage.getItem(REMOTE_KEY) || '{}') || {}; } catch { this.remote = {}; }
    try { this.session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { this.session = null; }
    this.profile = this.session;
    this.pending = !!this.override;
    await this.loadUsers();
    if (this.session) {
      const found = this.findById(this.session.username);
      if (!found || found.role !== this.session.role || this.isLocked(found)) this.expire();
    }
    this.render();
  },

  render() {
    this.onChange();
  },

  async loadUsers() {
    let text = null;
    if (navigator.onLine) {
      try {
        const res = await fetch(USERS_URL(), { cache: 'no-store' });
        if (res.ok) {
          text = await res.text();
          if (typeof cachePut === 'function') {
            await cachePut(USERS_URL(), new Response(text, { headers: { 'Content-Type': 'application/json' } }));
          }
        }
      } catch { /* sin red usamos la copia guardada */ }
    }
    if (!text && typeof cacheGet === 'function') {
      const cached = await cacheGet(USERS_URL());
      if (cached) {
        try { text = await cached.text(); } catch { text = null; }
      }
    }
    if (!text) return;
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.users)) return;
      this.users = parsed;
      const nextRemote = {};
      for (const user of parsed.users) {
        const id = String(user.id || user.username).toLowerCase();
        const active = user.active === 0 ? 0 : 1;
        const failed = Number(user.failed) || 0;
        nextRemote[id] = { active, failed };
        // Solo levantamos el bloqueo local cuando el archivo publicado cambia
        // de bloqueado (active=0 o failed>=3) a activo con failed=0.
        const previous = this.remote[id];
        const wasBlocked = previous && (previous.active === 0 || previous.failed >= MAX_FAILED_LOGINS);
        if (wasBlocked && active === 1 && failed === 0 && this.activityFor(id).locked) {
          this.setActivity(id, { locked: false, failed: 0 });
          this.patchUser(id, { active: 1, failed: 0 });
        }
      }
      this.remote = nextRemote;
      try { localStorage.setItem(REMOTE_KEY, JSON.stringify(this.remote)); } catch { /* almacenamiento lleno */ }
    } catch { /* archivo mal formado: conservamos lo anterior */ }
  },

  data() {
    return this.override || this.users;
  },

  labelFor(id) {
    return this.labels[id] || id;
  },

  findById(id) {
    const key = String(id || '').toLowerCase();
    return (this.data().users || []).find((u) => String(u.id || u.username).toLowerCase() === key) || null;
  },

  async findUser(name) {
    const typed = String(name || '').trim();
    const id = authLooksLikeId(typed) ? typed.toLowerCase() : await authNameId(typed);
    return this.findById(id);
  },

  activityFor(id) {
    return this.activity[id] || { failed: 0, lastLogin: null, locked: false };
  },

  setActivity(id, fields) {
    const key = String(id || '').toLowerCase();
    this.activity[key] = { ...this.activityFor(key), ...fields };
    try { localStorage.setItem(ACTIVITY_KEY, JSON.stringify(this.activity)); } catch { /* almacenamiento lleno */ }
  },

  failedFor(user) {
    const id = user?.id || user?.username;
    const local = Number(this.activityFor(id).failed) || 0;
    const published = Number(user?.failed) || 0;
    return Math.max(local, published);
  },

  isLocked(user) {
    const id = user?.id || user?.username;
    return user?.active === 0 || user?.locked === true ||
      !!this.activityFor(id).locked || this.failedFor(user) >= MAX_FAILED_LOGINS;
  },

  async hashPassword(password, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' },
      key,
      256
    );
    return authB64url(new Uint8Array(bits));
  },

  async verifyPassword(password, user) {
    if (!user || !user.salt || !user.hash) return false;
    try {
      const hash = await this.hashPassword(password, authFromB64url(user.salt));
      return hash === user.hash;
    } catch {
      return false;
    }
  },

  saveLabels() {
    try { localStorage.setItem(LABELS_KEY, JSON.stringify(this.labels)); } catch { /* almacenamiento lleno */ }
  },

  saveOverride(data) {
    this.override = data;
    this.pending = true;
    try { localStorage.setItem(OVERRIDE_KEY, JSON.stringify(data)); } catch { /* almacenamiento lleno */ }
    this.render();
  },

  /* Cambia active/failed/lastLogin sin volver a hashing la contraseña. */
  patchUser(id, fields) {
    const data = JSON.parse(JSON.stringify(this.data()));
    const key = String(id || '').toLowerCase();
    const record = data.users.find((u) => String(u.id || u.username).toLowerCase() === key);
    if (!record) return false;
    Object.assign(record, fields);
    this.saveOverride(data);
    return true;
  },

  async login(name, password) {
    await this.loadUsers();
    const user = await this.findUser(name);
    if (!user) throw new Error('Nombre o contraseña incorrectos');
    const id = user.id || user.username;
    if (this.isLocked(user)) {
      throw new Error('Usuario bloqueado. Pide al administrador que te desbloquee.');
    }
    if (!(await this.verifyPassword(password, user))) {
      const failed = this.failedFor(user) + 1;
      const blocked = failed >= MAX_FAILED_LOGINS;
      this.setActivity(id, { failed, locked: blocked });
      this.patchUser(id, { active: blocked ? 0 : 1, failed });
      if (blocked) {
        throw new Error('Usuario bloqueado tras 3 intentos fallidos. Pide al administrador que te desbloquee.');
      }
      throw new Error(`Nombre o contraseña incorrectos (${failed}/3 intentos)`);
    }
    const now = new Date().toISOString();
    this.setActivity(id, { failed: 0, locked: false, lastLogin: now });
    this.patchUser(id, { active: 1, failed: 0, lastLogin: now });
    this.session = { username: id, role: user.role || 'user', at: Date.now() };
    this.profile = this.session;
    localStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
    this.render();
    return { user: this.profile };
  },

  expire() {
    this.session = null;
    this.profile = null;
    localStorage.removeItem(SESSION_KEY);
    this.render();
  },

  async logout() {
    this.expire();
  },

  async changePassword(currentPassword, newPassword) {
    const user = this.findById(this.session?.username);
    if (!user) throw new Error('Sesión caducada');
    if (!(await this.verifyPassword(currentPassword, user))) {
      throw new Error('La contraseña actual no es correcta');
    }
    if (String(newPassword || '').length < 8) {
      throw new Error('La nueva contraseña debe tener al menos 8 caracteres');
    }
    await this.updateUser(user.id || user.username, newPassword, user.role);
    return { ok: true };
  },

  async updateUser(id, password, role) {
    const data = JSON.parse(JSON.stringify(this.data()));
    const key = String(id || '').toLowerCase();
    const index = data.users.findIndex((u) => String(u.id || u.username).toLowerCase() === key);
    const previous = index >= 0 ? data.users[index] : {};
    const salt = authB64url(authRandom(16));
    const hash = await this.hashPassword(password, authFromB64url(salt));
    const record = {
      id: key,
      role: role || previous.role || 'user',
      salt,
      hash,
      active: previous.active === 0 ? 0 : 1,
      failed: Number(previous.failed) || 0,
      lastLogin: previous.lastLogin || null,
    };
    if (index >= 0) data.users[index] = record;
    else data.users.push(record);
    this.saveOverride(data);
  },

  async listUsers() {
    return (this.data().users || []).map((u) => {
      const id = u.id || u.username;
      const act = this.activityFor(id);
      const failed = this.failedFor(u);
      return {
        id,
        username: this.labelFor(id),
        role: u.role || 'user',
        active: u.active === 0 ? 0 : 1,
        failed,
        lastLogin: act.lastLogin || u.lastLogin || null,
        locked: this.isLocked(u),
      };
    });
  },

  async createUser(name, password, role) {
    const label = String(name || '').trim();
    if (label.length < 2 || label.length > 40) {
      throw new Error('Escribe un nombre de 2 a 40 caracteres');
    }
    if (String(password || '').length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
    if (!['user', 'admin'].includes(role)) throw new Error('El perfil debe ser usuario o administrador');
    const id = await authNameId(label);
    if (this.findById(id)) throw new Error('Ese nombre ya existe');
    this.labels[id] = label;
    this.saveLabels();
    await this.updateUser(id, password, role);
    return { ok: true, id, label };
  },

  async deleteUser(name) {
    const user = await this.findUser(name);
    if (!user) throw new Error('No existe ese usuario');
    const id = user.id || user.username;
    if (this.session && this.session.username.toLowerCase() === id.toLowerCase()) {
      throw new Error('No puedes borrar tu propio usuario');
    }
    const data = JSON.parse(JSON.stringify(this.data()));
    if (user.role === 'admin' && data.users.filter((u) => u.role === 'admin').length <= 1) {
      throw new Error('No puedes borrar el último administrador');
    }
    data.users = data.users.filter((u) => String(u.id || u.username).toLowerCase() !== id.toLowerCase());
    delete this.labels[id];
    this.saveLabels();
    this.saveOverride(data);
    return { ok: true };
  },

  async resetPassword(name, password) {
    const user = await this.findUser(name);
    if (!user) throw new Error('No existe ese usuario');
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const bytes = authRandom(12);
    let temporary = '';
    for (const byte of bytes) temporary += alphabet[byte % alphabet.length];
    const next = password || temporary;
    const id = user.id || user.username;
    await this.updateUser(id, next, user.role);
    this.setActivity(id, { failed: 0, locked: false });
    this.patchUser(id, { active: 1, failed: 0 });
    return { ok: true, temporaryPassword: password ? undefined : temporary };
  },

  async setLocked(id, locked) {
    const data = JSON.parse(JSON.stringify(this.data()));
    const record = data.users.find((u) => String(u.id || u.username).toLowerCase() === String(id).toLowerCase());
    if (!record) throw new Error('No existe ese usuario');
    record.active = locked ? 0 : 1;
    record.failed = 0;
    this.setActivity(id, { failed: 0, locked: false });
    this.saveOverride(data);
  },

  publicData() {
    const data = this.data();
    return {
      version: data.version || 1,
      users: (data.users || []).map((u) => {
        const id = u.id || u.username;
        const act = this.activityFor(id);
        return {
          id,
          role: u.role || 'user',
          salt: u.salt,
          hash: u.hash,
          active: u.active === 0 ? 0 : 1,
          failed: this.failedFor(u),
          lastLogin: act.lastLogin || u.lastLogin || null,
        };
      }),
    };
  },

  usersJson() {
    return JSON.stringify(this.publicData(), null, 2);
  },

  privateJson() {
    return JSON.stringify({ version: 1, labels: this.labels }, null, 2);
  },

  downloadFile(name, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  downloadUsers() {
    this.downloadFile('users.json', this.usersJson());
  },

  downloadPrivate() {
    this.downloadFile('conductores-privados.json', this.privateJson());
  },

  importPrivate(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('El archivo no es JSON válido'); }
    if (!parsed || !parsed.labels || typeof parsed.labels !== 'object') {
      throw new Error('No es la lista privada de BusLine');
    }
    this.labels = { ...this.labels, ...parsed.labels };
    this.saveLabels();
    this.render();
  },

  discardChanges() {
    this.override = null;
    this.pending = false;
    localStorage.removeItem(OVERRIDE_KEY);
    this.render();
  },
};
