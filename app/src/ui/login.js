/* ==========================================================================
 * Nxtcell MES — ui/login.js
 * Sign-in screen for the multi-user server build. Fully keyboard operable and
 * screen-reader labelled; falls back to nothing at all in standalone mode.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util;
  const esc = U.esc;
  const Login = (MES.login = {});

  function brand() {
    const c = (MES.net && MES.net.config && MES.net.config.branding) || {};
    return {
      appName: c.appName || 'Nxtcell MES',
      company: c.company || 'Nxtcell Mobility India',
      tagline: c.tagline || 'Manufacturing Execution System',
      logoText: c.logoText || 'NX',
      logoUrl: c.logoUrl || '',
      accent: c.accent || '#3b82f6',
      accent2: c.accent2 || '#8b5cf6',
      note: c.loginNote || '',
      support: c.supportEmail || ''
    };
  }

  Login.show = function (opts) {
    opts = opts || {};
    const b = brand();
    const root = document.getElementById('app') || document.body;
    document.title = b.appName + ' — Sign in';

    root.innerHTML = `
      <div class="login-wrap">
        <div class="login-bg" aria-hidden="true"></div>
        <main class="login-card" role="main">
          <div class="login-brand">
            ${b.logoUrl
              ? `<img src="${esc(b.logoUrl)}" alt="" class="login-logo-img">`
              : `<div class="login-logo" aria-hidden="true" style="background:linear-gradient(135deg,${esc(b.accent)},${esc(b.accent2)})">${esc(b.logoText)}</div>`}
            <div>
              <h1>${esc(b.appName)}</h1>
              <p class="subtle">${esc(b.company)} · ${esc(b.tagline)}</p>
            </div>
          </div>

          <form id="login-form" class="login-form" novalidate autocomplete="on">
            <div class="field">
              <label for="login-user">User ID, email or employee number</label>
              <input class="input" id="login-user" name="userId" autocomplete="username"
                     autocapitalize="none" spellcheck="false" required
                     aria-describedby="login-help" value="${esc(opts.userId || '')}">
            </div>
            <div class="field">
              <label for="login-pass">Password</label>
              <div class="input-affix">
                <input class="input" id="login-pass" name="password" type="password"
                       autocomplete="current-password" required>
                <button type="button" class="affix-btn" id="login-reveal"
                        aria-label="Show password" aria-pressed="false">Show</button>
              </div>
            </div>
            <div id="login-error" class="login-error" role="alert" aria-live="assertive" hidden></div>
            <button class="btn primary lg" type="submit" id="login-submit">Sign in</button>
            <p id="login-help" class="small subtle">${esc(b.note)}</p>
          </form>

          <div id="login-demo" class="login-demo" hidden>
            <div class="login-divider"><span>or explore a role</span></div>
            <div class="login-roles" id="login-roles" role="group" aria-label="Demonstration accounts"></div>
          </div>

          <footer class="login-foot small subtle">
            <span id="login-status">Checking server…</span>
            ${b.support ? ` · <a href="mailto:${esc(b.support)}">${esc(b.support)}</a>` : ''}
          </footer>
        </main>
      </div>`;

    const form = document.getElementById('login-form');
    const errEl = document.getElementById('login-error');
    const btn = document.getElementById('login-submit');
    const userEl = document.getElementById('login-user');
    const passEl = document.getElementById('login-pass');

    document.getElementById('login-reveal').addEventListener('click', function () {
      const shown = passEl.type === 'text';
      passEl.type = shown ? 'password' : 'text';
      this.textContent = shown ? 'Show' : 'Hide';
      this.setAttribute('aria-pressed', String(!shown));
      this.setAttribute('aria-label', shown ? 'Show password' : 'Hide password');
      passEl.focus();
    });

    function showError(msg) {
      errEl.textContent = msg;
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }

    async function attempt(userId, password) {
      errEl.hidden = true;
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      try {
        const out = await MES.net.login(userId, password);
        btn.textContent = 'Loading plant…';
        await MES.startSession(out);
      } catch (e) {
        showError(e.message || 'Sign-in failed.');
        passEl.value = '';
        passEl.focus();
      }
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      const u = userEl.value.trim();
      if (!u) { showError('Enter your user id, email or employee number.'); userEl.focus(); return; }
      if (!passEl.value) { showError('Enter your password.'); passEl.focus(); return; }
      attempt(u, passEl.value);
    });

    (userEl.value ? passEl : userEl).focus();

    // Demonstration accounts — only offered when the server advertises them.
    MES.net.api('GET', '/api/directory', undefined, { anonymous: true }).then((d) => {
      const st = document.getElementById('login-status');
      if (st) st.textContent = 'Connected · ' + (MES.net.serverInfo && MES.net.serverInfo.config.branding.company || '');
      if (!d || !d.users || !d.users.length) return;
      document.getElementById('login-demo').hidden = false;
      document.getElementById('login-roles').innerHTML = d.users.map((u) => `
        <button type="button" class="role-chip" data-user="${esc(u.id)}" data-role="${esc(u.roleName)}">
          <span class="dot dot-${esc(u.color)}" aria-hidden="true"></span>
          <span class="rc-name">${esc(u.name)}</span>
          <span class="rc-role">${esc(u.roleName)}</span>
        </button>`).join('');
      document.getElementById('login-roles').addEventListener('click', (ev) => {
        const chip = ev.target.closest('[data-user]');
        if (!chip) return;
        userEl.value = chip.getAttribute('data-user');
        passEl.focus();
        errEl.hidden = true;
        errEl.textContent = '';
      });
    }).catch(() => {
      const st = document.getElementById('login-status');
      if (st) st.textContent = 'Server unreachable';
    });
  };

  /** Forced password change after an administrator reset. */
  Login.changePassword = function (onDone) {
    const H = MES.ui;
    H.modal({
      title: 'Choose a new password',
      subtitle: 'Your password was reset by an administrator.',
      size: 'narrow',
      dismissable: false,
      body: `<div class="col" style="gap:12px">
        ${H.field({ label: 'Current password', name: 'current', type: 'password' })}
        ${H.field({ label: 'New password', name: 'next', type: 'password', hint: 'At least 10 characters, mixing upper case, lower case and digits.' })}
        ${H.field({ label: 'Confirm new password', name: 'confirm', type: 'password' })}
      </div>`,
      okText: 'Update password',
      onOk: async (d) => {
        if (d.next !== d.confirm) { H.err('Passwords do not match', 'Re-enter the new password.'); return false; }
        try {
          await MES.net.api('POST', '/api/auth/password', { current: d.current, next: d.next });
          H.ok('Password updated');
          if (onDone) onDone();
        } catch (e) { H.err('Could not update password', e.message); return false; }
      }
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
