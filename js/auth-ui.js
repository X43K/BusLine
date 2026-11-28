/* Pantallas de acceso, perfil y administración de usuarios. */

function showModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function hideModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

function selectTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === name);
  });
  const stops = document.getElementById('stopsTab');
  const notices = document.getElementById('noticesTab');
  const admin = document.getElementById('adminTab');
  if (stops) stops.hidden = name !== 'stops';
  if (notices) notices.hidden = name !== 'notices';
  if (admin) admin.hidden = name !== 'admin' || !Auth.isAdmin();
  if (name === 'admin' && Auth.isAdmin()) renderAdmin().catch(() => {});
}

function applyAuthUI() {
  const logged = Auth.loggedIn();
  const loginScreen = document.getElementById('loginScreen');
  const userBtn = document.getElementById('userBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const adminTab = document.getElementById('adminTab');

  if (loginScreen) loginScreen.hidden = logged;
  if (userBtn) userBtn.textContent = Auth.profile?.username ? `👤 ${Auth.profile.username}` : 'Entrar';
  if (logoutBtn) logoutBtn.hidden = !logged;
  if (adminTab) adminTab.hidden = !Auth.isAdmin();

  if (!Auth.isAdmin() && adminTab && adminTab.classList.contains('active')) selectTab('stops');
}

async function renderAdmin() {
  const list = document.getElementById('adminUsers');
  const count = document.getElementById('adminCount');
  if (!list) return;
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
      head.innerHTML = `<strong>${escapeHtml(user.username)}</strong><span class="pill">${user.role === 'admin' ? 'admin' : 'usuario'}</span>`;
      const actions = document.createElement('div');
      actions.className = 'admin-user-actions';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'btn btn-small';
      reset.textContent = 'Restablecer';
      reset.dataset.reset = user.username;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-small';
      remove.textContent = 'Eliminar';
      remove.dataset.delete = user.username;
      actions.append(reset, remove);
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
            window.prompt(`Contraseña temporal para ${username} (cópiala):`, result.temporaryPassword);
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

    list.querySelectorAll('[data-delete]').forEach((button) => {
      button.addEventListener('click', async () => {
        const username = button.dataset.delete;
        if (!window.confirm(`¿Eliminar al usuario ${username}?`)) return;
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
        if (name) name.textContent = `Conectado como ${Auth.profile?.username || ''}${Auth.isAdmin() ? ' · administrador' : ''}`;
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
        toast('Contraseña cambiada');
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
