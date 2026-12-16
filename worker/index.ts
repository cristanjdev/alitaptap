import { matchMemorialPath } from '../shared/paths.ts';
import { handleApi } from './api.ts';
import type { AppEnv } from './env.ts';
import { scheduledReminders } from './reminders.ts';
import { renderMemorialPage } from './share.ts';

/**
 * Runs only for /api/*, /m/* and /fil/m/* (see runWorkerFirst in cloudflare.config.ts).
 * Every other path is served straight from the static assets without waking the Worker.
 */
export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, ctx);

    const memorial = matchMemorialPath(url.pathname);
    if (memorial && (request.method === 'GET' || request.method === 'HEAD')) {
      return renderMemorialPage(request, env, memorial);
    }
    return env.ASSETS.fetch(request);
  },

  /** The hourly cron trigger: date reminders. */
  async scheduled(controller, env, ctx): Promise<void> {
    ctx.waitUntil(scheduledReminders(env, controller.scheduledTime));
  },
} satisfies ExportedHandler<AppEnv>;
