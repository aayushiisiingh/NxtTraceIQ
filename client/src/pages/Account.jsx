import { Form, Link, useActionData, useNavigation, redirect } from 'react-router';
import { actionError, api } from '../api.js';
import { Brand, ErrorNotice } from '../components/ui.jsx';

export const accountAction = (register) => async ({ request }) => {
  const data = Object.fromEntries(await request.formData());
  try {
    await api(register ? '/auth/register' : '/auth/login', { method: 'POST', data, signal: request.signal });
  } catch (error) {
    return actionError(error);
  }
  return redirect(register ? '/workspace/new' : '/workspace');
};

export function Account({ register = false }) {
  const error = useActionData();
  const busy = useNavigation().state !== 'idle';
  const title = register ? 'Create an account' : 'Sign in';

  return (
    <main className="account-layout">
      <Brand />
      <section className="surface panel account-panel">
        <h1>{title}</h1>
        <p className="muted">{register ? 'Create your account to set up a project.' : 'Open your NxtTraceIQ workspace.'}</p>
        <Form method="post" className="form-stack">
          <ErrorNotice error={error} />
          {register && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
          <label>Email<input type="email" name="email" autoComplete="email" required maxLength={254} /></label>
          <label>Password
            <input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'}
              required minLength={register ? 12 : undefined} aria-describedby={register ? 'password-hint' : undefined} />
          </label>
          {register && <p className="muted hint" id="password-hint">Use at least 12 characters and up to 72 bytes.</p>}
          <button className="button button-primary" disabled={busy}>{busy ? 'Submitting…' : title}</button>
        </Form>
        <p className="muted auth-switch">
          {register ? 'Already have an account? ' : 'New to NxtTraceIQ? '}
          <Link className="nav-link" to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </section>
    </main>
  );
}
