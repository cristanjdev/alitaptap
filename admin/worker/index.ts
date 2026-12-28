import { apiError } from '../../worker/http.ts';
import { handleAdminApi } from './api.ts';
import type { AdminEnv } from './env.ts';
import { sendReviewAlert } from './review-alert.ts';

/**
 * The admin app's Worker (admin.alitaptap.workers.dev). Runs only for /api/* (see
 * admin/cloudflare.config.ts); the pages are static files with their headers in
 * admin/public/_headers.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      const response = await handleAdminApi(request, env);
      response.headers.set('X-Robots-Tag', 'noindex, nofollow');
      return response;
    } catch (error) {
      console.error('Admin API failed', url.pathname, error);
      return apiError(500, 'server_error');
    }
  },

  /** The hourly cron trigger: tells staff when something waits for review. */
  async scheduled(controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      sendReviewAlert(env, new Date(controller.scheduledTime)).catch((error: unknown) => console.error('Review alert failed', error)),
    );
  },
} satisfies ExportedHandler<AdminEnv>;
