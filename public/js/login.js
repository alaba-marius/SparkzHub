/* Sparkz Hub — admin login form */
(() => {
  const form = document.getElementById('loginForm');
  const usernameInput = document.getElementById('loginUsername');
  const passwordInput = document.getElementById('loginPassword');
  const submitBtn = document.getElementById('loginSubmit');
  const errorEl = document.getElementById('loginError');

  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.remove('d-none');
  }

  function hideError() {
    errorEl.classList.add('d-none');
    errorEl.textContent = '';
  }

  [usernameInput, passwordInput].forEach((input) => {
    input.addEventListener('input', hideError);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideError();
    submitBtn.disabled = true;

    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: usernameInput.value.trim(),
          password: passwordInput.value,
        }),
      });

      if (response.ok) {
        location.href = '/';
        return;
      }

      if (response.status === 429) {
        showError('Too many attempts, try again later.');
      } else {
        showError('Wrong username or password.');
      }
    } catch {
      showError('Could not sign in. Try again.');
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
