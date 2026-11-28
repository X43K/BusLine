/* Sesión de BusLine contra el Worker de autenticación.
 * El token y el perfil se guardan en el móvil para poder seguir usando
 * la app sin cobertura una vez iniciada sesión. */

const AUTH_TOKEN_KEY = 'busline-auth-token';
const AUTH_PROFILE_KEY = 'busline-auth-profile';

const Auth = {
  base: '',
  token: '',
  profile: null,
  onChange: () => {},

  configured() {
    return !!this.base;
  },

  loggedIn() {
    return !!this.token;
  },

  isAdmin() {
    return this.profile && this.profile.role === 'admin';
  },

  async init(config, onChange) {
    this.base = String(config.authBase || '').replace(/\/+$/, '');
    this.onChange = onChange || (() => {});
    this.token = localStorage.getItem(AUTH_TOKEN_KEY) || '';
    try {
      this.profile = JSON.parse(localStorage.getItem(AUTH_PROFILE_KEY) || 'null');
    } catch {
      this.profile = null;
    }
    if (this.token && this.base && navigator.onLine) {
      try {
        const me = await this.api('/api/me');
        this.setProfile(me.user);
      } catch {
        /* Sin red: seguimos con el perfil guardado para trabajar offline */
      }
    }
    this.render();
  },

  render() {
    this.onChange();
  },

  setProfile(profile) {
    this.profile = profile || null;
    localStorage.setItem(AUTH_PROFILE_KEY, JSON.stringify(this.profile || {}));
    this.render();
  },

  expire() {
    this.token = '';
    this.profile = null;
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_PROFILE_KEY);
    this.render();
  },

  async api(path, options = {}) {
    if (!this.base) throw new Error('Falta configurar authBase en config.json');
    const method = options.method || 'GET';
    const headers = { Accept: 'application/json' };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.auth !== false && this.token) headers.Authorization = `Bearer ${this.token}`;

    let res;
    try {
      res = await fetch(this.base + path, {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
      });
    } catch {
      throw new Error('Sin conexión con el servidor de accesos');
    }

    let data = {};
    try { data = await res.json(); } catch { /* respuesta vacía */ }

    if (!res.ok) {
      if (res.status === 401 && path !== '/api/login') this.expire();
      throw new Error(data.error || `Error ${res.status}`);
    }
    return data;
  },

  async login(username, password) {
    const data = await this.api('/api/login', {
      method: 'POST',
      body: { username, password },
      auth: false,
    });
    this.token = data.token;
    localStorage.setItem(AUTH_TOKEN_KEY, this.token);
    this.setProfile(data.user);
    return data.user;
  },

  async logout() {
    this.expire();
  },

  async changePassword(currentPassword, newPassword) {
    return this.api('/api/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  },

  async listUsers() {
    const data = await this.api('/api/users');
    return data.users || [];
  },

  async createUser(username, password, role) {
    return this.api('/api/users', { method: 'POST', body: { username, password, role } });
  },

  async deleteUser(username) {
    return this.api(`/api/users/${encodeURIComponent(username)}`, { method: 'DELETE' });
  },

  async resetPassword(username, password) {
    return this.api(`/api/users/${encodeURIComponent(username)}/reset-password`, {
      method: 'POST',
      body: password ? { password } : {},
    });
  },
};
