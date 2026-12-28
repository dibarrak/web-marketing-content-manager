import { useState, type FormEvent } from 'react';
import { signIn } from '@lib/auth-client';
import { BASE, withBase } from '@lib/base-path';
import { safeRedirectPath } from '@lib/safe-redirect';
import styles from './LoginForm.module.scss';

// Self sign-up is disabled (PRODU-105161 F2): accounts are created only by a
// super-admin from /admin/users.
export default function LoginForm({ next }: { next?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await signIn.email({ email, password });
      if (res.error) {
        // Single neutral message: never reveal whether the account exists.
        setError('Correo o contraseña incorrectos.');
      } else {
        // Re-validate client-side as defense in depth (the prop is already
        // sanitized on the server).
        window.location.href = safeRedirectPath(next, BASE, withBase('dashboard'));
      }
    } catch {
      setError('Error inesperado. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <h1 className={styles.title}>Iniciar sesión</h1>

      <label className={styles.field}>
        <span>Correo</span>
        <input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>

      <label className={styles.field}>
        <span>Contraseña</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          minLength={10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>

      <a className={styles.forgot} href={withBase('forgot-password')}>
        ¿Olvidaste tu contraseña?
      </a>

      {error && <p className={styles.error}>{error}</p>}

      <button type="submit" className={styles.submit} disabled={loading}>
        {loading ? '…' : 'Entrar'}
      </button>
    </form>
  );
}
