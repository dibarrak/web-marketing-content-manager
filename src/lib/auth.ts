import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/admin/access';
import { getDb, schema } from './db';

// Access-control roles for the admin plugin. Any role listed in `adminRoles`
// MUST be defined here, so all three app roles are declared.
const ac = createAccessControl(defaultStatements);
const roles = {
  // Full Better Auth admin permissions — may manage users.
  'super-admin': ac.newRole({
    user: ['create', 'list', 'set-role', 'ban', 'impersonate', 'delete', 'set-password', 'get', 'update'],
    session: ['list', 'revoke', 'delete'],
  }),
  // App-level roles with no Better Auth user-management permissions; their
  // content access is enforced separately in @lib/authz.
  admin: ac.newRole({ user: [], session: [] }),
  editor: ac.newRole({ user: [], session: [] }),
};

/**
 * Per-request Better Auth instance. The D1 binding lives in runtime env,
 * so we build the instance lazily inside endpoints/middleware.
 */
export function getAuth(env: Env) {
  const db = getDb(env);
  return createAuth(
    drizzleAdapter(db, {
      provider: 'sqlite',
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
        rateLimit: schema.rateLimits,
      },
    }),
    env,
  );
}

/**
 * Builds the Better Auth instance for a given database adapter. Split out of
 * getAuth so tests can run the exact production config on an in-memory DB.
 */
export function createAuth(
  database: NonNullable<BetterAuthOptions['database']>,
  env: Pick<Env, 'BETTER_AUTH_SECRET' | 'BETTER_AUTH_URL'>,
) {
  return betterAuth({
    database,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    // Only the app's own origin may call the auth API with cookies, and only
    // relative callback URLs are accepted (PRODU-105162 F3).
    trustedOrigins: env.BETTER_AUTH_URL ? [new URL(env.BETTER_AUTH_URL).origin] : [],
    emailAndPassword: {
      enabled: true,
      // PRODU-105161 F2: no public registration. Accounts are created only by a
      // super-admin via POST /api/admin/users (auth.api.createUser), which is
      // unaffected by this flag.
      disableSignUp: true,
      autoSignIn: false,
      minPasswordLength: 10,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh once a day
      // PRODU-105161 F4: the signed `session_data` cookie cache let a session
      // survive sign-out / revocation / password change, and update-user could
      // re-issue it. Every request now validates the session row in D1.
      cookieCache: { enabled: false },
    },
    advanced: {
      // Webflow Cloud runs on Cloudflare: the client IP arrives in
      // cf-connecting-ip (x-forwarded-for is client-controllable).
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    // In-memory storage is per-isolate on Workers (ineffective), so counters
    // live in D1 (`rate_limits`).
    rateLimit: {
      enabled: true,
      storage: 'database',
      modelName: 'rateLimit',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/change-password': { window: 60, max: 5 },
      },
    },
    user: {
      additionalFields: {
        // JSON-encoded CollectionKey[] for editors; null = full access.
        // input:false so it can't be self-assigned at signup — only the
        // super-admin sets it through the admin endpoints.
        allowedSections: { type: 'string', required: false, input: false },
      },
    },
    plugins: [
      admin({
        ac,
        roles,
        // Users created by a super-admin default to 'editor' with no sections.
        defaultRole: 'editor',
        // Only 'super-admin' may use the admin endpoints (listUsers,
        // setRole, createUser, setUserPassword, …).
        adminRoles: ['super-admin'],
      }),
    ],
  });
}

export type AuthInstance = ReturnType<typeof getAuth>;
