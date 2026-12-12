(() => {
  const title = document.getElementById('authTitle');
  const message = document.getElementById('authMessage');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const mode = new URLSearchParams(location.search).get('mode') === 'register' ? 'register' : 'login';

  title.textContent = mode === 'register' ? 'Create Account' : 'Login';
  loginForm.hidden = mode !== 'login';
  registerForm.hidden = mode !== 'register';

  function showMessage(text, kind = '') {
    message.hidden = !text;
    message.textContent = text;
    message.className = `auth-message ${kind}`;
  }

  async function request(path, body) {
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok) throw new Error(result.error || 'अभी अनुरोध पूरा नहीं हो सका।');
    return result;
  }

  async function submit(form, endpoint) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      showMessage('कृपया प्रतीक्षा करें…');
      try {
        await request(endpoint, Object.fromEntries(new FormData(form)));
        showMessage('सफल। आपका फ़ार्म खुल रहा है…', 'success');
        location.replace('/views/dashboard.html');
      } catch (error) {
        showMessage(error.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  submit(loginForm, '/api/auth/login');
  submit(registerForm, '/api/auth/register');

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then(response => { if (response.ok) location.replace('/views/dashboard.html'); })
    .catch(() => {});
})();
