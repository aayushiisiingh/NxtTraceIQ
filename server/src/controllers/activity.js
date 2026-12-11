import { isForeignBrowserOrigin } from '../middleware/inputs.js';
import { ApiError } from '../middleware/errors.js';
import { sessionUserId } from '../middleware/auth.js';
import { User } from '../models/user.js';
import { Project } from '../models/project.js';
import { projectAccess } from '../services/projects.js';
import { activityHistory, activityLimit, recentActivity } from '../services/activity.js';

export async function activity(_req, res) {
  // No query parameters: preserve the legacy response exactly
  // ({ events } with the latest 50, newest-first). With filters or
  // pagination supplied, return the paginated envelope instead.
  const query = res.locals.query ?? {};
  const paginated = query.type !== undefined || query.from !== undefined || query.to !== undefined
    || query.limit !== undefined || query.offset !== undefined;
  if (!paginated) {
    res.json({ events: await recentActivity(res.locals.project.id) });
    return;
  }
  const { events, total, limit, offset } = await activityHistory(res.locals.project.id, {
    type: query.type,
    from: query.from ? new Date(query.from) : undefined,
    to: query.to ? new Date(query.to) : undefined,
    limit: query.limit ?? activityLimit,
    offset: query.offset ?? 0,
  });
  res.json({ events, total, limit, offset });
}

export function activityStream(secret, { intervalMs = 2000, lifetimeMs = 25000 } = {}) {
  const users = new Map();
  let open = 0;
  return (req, res) => {
    if (isForeignBrowserOrigin(req)) {
      throw new ApiError(403, 'CROSS_ORIGIN', 'Open this activity timeline from the application origin.');
    }
    const { project, user } = res.locals;
    if (open >= 60 || (users.get(user.id) ?? 0) >= 3) {
      throw new ApiError(429, 'STREAM_LIMIT', 'Close another timeline tab and try again.');
    }

    open += 1;
    users.set(user.id, (users.get(user.id) ?? 0) + 1);
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 1000\n\n');

    let closed = false;
    let timer;
    let snapshot;
    const lifetime = setTimeout(() => res.end(), lifetimeMs);
    res.once('close', () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(lifetime);
      open -= 1;
      const count = (users.get(user.id) ?? 1) - 1;
      if (count) users.set(user.id, count);
      else users.delete(user.id);
    });

    async function canRead() {
      if (sessionUserId(req, secret) !== user.id) return false;
      const [membership, account] = await Promise.all([
        Project.exists({ _id: project.id, ...projectAccess(user.id) }).maxTimeMS(3000),
        User.exists({ _id: user.id }).maxTimeMS(3000),
      ]);
      return Boolean(membership && account);
    }

    async function send() {
      try {
        if (!await canRead()) {
          if (!closed) res.end('event: access-revoked\ndata: {}\n\n');
          return;
        }
        if (closed) return;
        const events = await recentActivity(project.id);
        const contents = JSON.stringify({ events });
        if (closed) return;
        if (snapshot !== contents) {
          if (!await canRead()) {
            if (!closed) res.end('event: access-revoked\ndata: {}\n\n');
            return;
          }
          if (closed) return;
          snapshot = contents;
          if (!res.write(`event: snapshot\ndata: ${contents}\n\n`)) return res.end();
        } else if (!res.write(': keep-alive\n\n')) return res.end();
        timer = setTimeout(send, intervalMs);
      } catch {
        if (!closed) res.end();
      }
    }

    void send();
  };
}
