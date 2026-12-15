import { Hono } from 'hono';
import auth from './routes/auth';
import albums from './routes/albums';
import media from './routes/media';
import users from './routes/users';
import type { Env, WorkerVariables } from './types';

const app = new Hono<{ Bindings: Env; Variables: WorkerVariables }>();

// Apply baseline security & privacy headers on all API responses
app.use('/api/*', async (c, next) => {
  await next();
  c.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
});

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'our-private-vault' });
});

app.route('/api/auth', auth);
app.route('/api/users', users);
app.route('/api/media', media);
app.route('/api/albums', albums);

// Fallback for non-API requests when Worker runs directly
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not found', 404);
});

export default app;
