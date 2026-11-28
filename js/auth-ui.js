/* Pantallas de acceso, perfil y administración de usuarios. */

function formatAuthDate(value) {
  if (!value) return 'nunca';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'desconocida' : date.toLocaleString();
}

async function copyUsersJson() {
  const text = Auth.usersJson();
  try {
    await navigator.clipboard.writeText(text);
    toast('users.json copiado. Pégalo en GitHub.');
    return;
  } catch { /* algunos navegadores solo permiten copiar con el método antiguo */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;left:-9999px;top:0;';
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  toast(copied ? 'users.json copiado. Pégalo en GitHub.' : 'No se pudo copiar: usa Descargar users.json');
}

function showModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function hideModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

function selectTab(name) {
  if (name === 'admin' && !Auth.isAdmin()) name = 'stops';
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === name);
  });
  const stops = document.getElementById('stopsTab');
  const notices = document.getElementById('noticesTab');
  const adminPanel = document.getElementById('adminPanel');
  if (stops) stops.hidden = name !== 'stops';
  if (notices) notices.hidden = name !== 'notices';
  if (adminPanel) adminPanel.hidden = name !== 'admin' || !Auth.isAdmin();
  if (name === 'admin' && Auth.isAdmin()) renderAdmin().catch(() => {});
  if (typeof syncMobileLayout === 'function') syncMobileLayout();
}

function applyAuthUI() {
  const logged = Auth.loggedIn();
  const loginScreen = document.getElementById('loginScreen');
  const userBtn = document.getElementById('userBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const adminTab = document.getElementById('adminTab');
  const adminPanel = document.getElementById('adminPanel');
  const openAdminBtn = document.getElementById('openAdminBtn');
  const pendingBar = document.getElementById('pendingBar');
  const pendingText = document.getElementById('pendingText');
  const pendingAdminActions = document.getElementById('pendingAdminActions');

  if (loginScreen) loginScreen.hidden = logged;
  if (userBtn) userBtn.textContent = Auth.profile?.username ? `👤 ${Auth.labelFor(Auth.profile.username)}` : 'Entrar';
  if (logoutBtn) logoutBtn.hidden = !logged;
  if (adminTab) adminTab.hidden = !Auth.isAdmin();
  if (!Auth.isAdmin() && adminPanel) adminPanel.hidden = true;
  if (openAdminBtn) openAdminBtn.hidden = !Auth.isAdmin();
  if (pendingBar) {
    pendingBar.hidden = !Auth.pending;
    if (pendingText) {
      pendingText.textContent = Auth.isAdmin()
        ? 'Cambios solo en este móvil. Copia o descarga users.json y súbelo a GitHub.'
        : 'Cambios solo en este móvil. Avisa al administrador para que publique users.json.';
    }
    if (pendingAdminActions) pendingAdminActions.hidden = !Auth.isAdmin();
  }

  if (!Auth.isAdmin() && adminTab && adminTab.classList.contains('active')) selectTab('stops');
  if (typeof syncMobileLayout === 'function') syncMobileLayout();

  const username = Auth.profile?.username || null;
  if (username !== progressUser) {
    saveProgressFor(progressUser);
    if (restoreMyProgress()) {
      loadRoute().then(applyPendingGuide);
    } else {
      pendingGuideIndex = -1;
    }
  }
}

async function renderAdmin() {
  const list = document.getElementById('adminUsers');
  const count = document.getElementById('adminCount');
  const hint = document.getElementById('adminHint');
  const discard = document.getElementById('discardUsersBtn');
  if (!list) return;
  if (hint) {
    hint.textContent = Auth.pending
      ? 'Cambios pendientes: descarga users.json y súbelo a data/users.json en GitHub.'
      : 'Usuarios leídos de data/users.json en GitHub.';
  }
  if (discard) discard.hidden = !Auth.pending;
  list.textContent = 'Cargando…';
  try {
    const users = await Auth.listUsers();
    if (count) count.textContent = `${users.length} usuarios`;
    list.textContent = '';
    for (const user of users) {
      const row = document.createElement('div');
      row.className = 'admin-user';
      const head = document.createElement('div');
      head.className = 'admin-user-head';
      const blocked = user.locked;
      head.innerHTML = `<strong>${escapeHtml(user.username)}</strong><small>${escapeHtml(user.id)}</small><small>Activo: ${user.active === 1 ? '1' : '0'} · Intentos fallidos: ${Number(user.failed) || 0}/3</small><small>Última conexión: ${escapeHtml(formatAuthDate(user.lastLogin))}</small><span class="pill">${user.role === 'admin' ? 'admin' : 'usuario'}</span>${blocked ? '<span class="pill locked">bloqueado</span>' : ''}`;
      const actions = document.createElement('div');
      actions.className = 'admin-user-actions';
      const lock = document.createElement('button');
      lock.type = 'button';
      lock.className = 'btn btn-small';
      lock.textContent = blocked ? 'Desbloquear' : 'Bloquear';
      lock.dataset.lock = user.id;
      lock.dataset.value = blocked ? '0' : '1';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'btn btn-small';
      reset.textContent = 'Restablecer';
      reset.dataset.reset = user.id;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-small';
      remove.textContent = 'Eliminar';
      remove.dataset.delete = user.id;
      actions.append(lock, reset, remove);
      row.append(head, actions);
      list.appendChild(row);
    }

    list.querySelectorAll('[data-reset]').forEach((button) => {
      button.addEventListener('click', async () => {
        const username = button.dataset.reset;
        button.disabled = true;
        try {
          const result = await Auth.resetPassword(username);
          if (result.temporaryPassword) {
            window.prompt(`Contraseña temporal para ${Auth.labelFor(username)} (cópiala):`, result.temporaryPassword);
          } else {
            toast('Contraseña actualizada');
          }
        } catch (error) {
          toast(error.message);
        } finally {
          button.disabled = false;
        }
      });
    });

    list.querySelectorAll('[data-lock]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = button.dataset.lock;
        const value = button.dataset.value === '1';
        button.disabled = true;
        try {
          await Auth.setLocked(id, value);
          toast(value ? 'Usuario bloqueado' : 'Usuario desbloqueado');
          await renderAdmin();
        } catch (error) {
          toast(error.message);
          button.disabled = false;
        }
      });
    });

    list.querySelectorAll('[data-delete]').forEach((button) => {
      button.addEventListener('click', async () => {
        const username = button.dataset.delete;
        if (!window.confirm(`¿Eliminar al usuario ${Auth.labelFor(username)}?`)) return;
        button.disabled = true;
        try {
          await Auth.deleteUser(username);
          toast('Usuario eliminado');
          await renderAdmin();
        } catch (error) {
          toast(error.message);
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    list.textContent = error.message;
  }
}

function bindAuthEvents() {
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const error = document.getElementById('loginError');
      const button = loginForm.querySelector('button[type="submit"]');
      error.textContent = '';
      button.disabled = true;
      try {
        await Auth.login(
          document.getElementById('loginUser').value.trim(),
          document.getElementById('loginPass').value
        );
        document.getElementById('loginPass').value = '';
        hideModal('loginScreen');
        toast('Sesión iniciada');
      } catch (err) {
        error.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    });
  }

  const userBtn = document.getElementById('userBtn');
  if (userBtn) {
    userBtn.addEventListener('click', () => {
      if (Auth.loggedIn()) {
        const name = document.getElementById('profileName');
        if (name) name.textContent = `Conectado como ${Auth.profile?.username ? Auth.labelFor(Auth.profile.username) : ''}${Auth.isAdmin() ? ' · administrador' : ''}`;
        const openAdmin = document.getElementById('openAdminBtn');
        if (openAdmin) openAdmin.hidden = !Auth.isAdmin();
        showModal('profileScreen');
      } else {
        showModal('loginScreen');
      }
    });
  }

  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      Auth.logout();
      selectTab('stops');
      toast('Sesión cerrada');
    });
  }

  const passwordForm = document.getElementById('passwordForm');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const error = document.getElementById('profileError');
      const next = document.getElementById('newPass').value;
      const repeat = document.getElementById('newPass2').value;
      error.textContent = '';
      if (next !== repeat) {
        error.textContent = 'Las contraseñas nuevas no coinciden';
        return;
      }
      const button = passwordForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await Auth.changePassword(document.getElementById('currentPass').value, next);
        passwordForm.reset();
        hideModal('profileScreen');
        toast('Contraseña cambiada. Publica users.json en GitHub');
      } catch (err) {
        error.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    });
  }

  const adminForm = document.getElementById('adminCreateForm');
  if (adminForm) {
    adminForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = adminForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await Auth.createUser(
          document.getElementById('newUsername').value.trim(),
          document.getElementById('newPassword').value,
          document.getElementById('newRole').value
        );
        adminForm.reset();
        toast('Usuario añadido');
        await renderAdmin();
      } catch (err) {
        toast(err.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  const exportBtn = document.getElementById('exportUsersBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      Auth.downloadUsers();
      toast('Sube el archivo descargado a data/users.json en GitHub');
    });
  }

  document.querySelectorAll('[data-copy-users]').forEach((button) => {
    button.addEventListener('click', () => copyUsersJson());
  });

  const downloadUsersFromBar = document.getElementById('downloadUsersFromBar');
  if (downloadUsersFromBar) {
    downloadUsersFromBar.addEventListener('click', () => {
      Auth.downloadUsers();
      toast('Sube el archivo descargado a data/users.json en GitHub');
    });
  }

  const exportPrivateBtn = document.getElementById('exportPrivateBtn');
  if (exportPrivateBtn) {
    exportPrivateBtn.addEventListener('click', () => {
      Auth.downloadPrivate();
      toast('Guarda ese archivo fuera de GitHub');
    });
  }

  const importPrivateInput = document.getElementById('importPrivateInput');
  if (importPrivateInput) {
    importPrivateInput.addEventListener('change', async () => {
      const file = importPrivateInput.files?.[0];
      if (!file) return;
      try {
        Auth.importPrivate(await file.text());
        toast('Lista privada importada');
        await renderAdmin();
      } catch (err) {
        toast(err.message);
      } finally {
        importPrivateInput.value = '';
      }
    });
  }

  const openAdminBtn = document.getElementById('openAdminBtn');
  if (openAdminBtn) {
    openAdminBtn.addEventListener('click', () => {
      hideModal('profileScreen');
      selectTab('admin');
    });
  }

  const discardBtn = document.getElementById('discardUsersBtn');
  if (discardBtn) {
    discardBtn.addEventListener('click', () => {
      Auth.discardChanges();
      toast('Cambios descartados');
      renderAdmin().catch(() => {});
    });
  }

  document.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => hideModal(button.dataset.close));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    if (backdrop.id === 'loginScreen') return;
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) hideModal(backdrop.id);
    });
  });
}
