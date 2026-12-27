import { Redis } from '@upstash/redis/cloudflare';
import { jsonResponse, verifyGoogleEmail } from '../_lib/auth';

interface Env {
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

/**
 * 要望フォームの受付。ログイン済みユーザーのみ、1日20件まで。
 * 内容は Upstash Redis のリスト `donburi:feedback` に保存する（読み出しAPIは公開しない）。
 */
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return jsonResponse({ error: 'Server configuration error.' }, 500);
  }

  const email = await verifyGoogleEmail(request, env);
  if (!email) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const body = (await request.json().catch(() => ({}))) as { message?: unknown };
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 1000) {
    return jsonResponse({ error: 'Message must be 1-1000 characters.' }, 400);
  }

  const redis = new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
  });

  const rlKey = `rl_feedback_${email}`;
  const count = await redis.incr(rlKey);
  if (count === 1) await redis.expire(rlKey, 86400);
  if (count > 20) {
    return jsonResponse({ error: 'Too many requests' }, 429);
  }

  await redis.lpush(
    'donburi:feedback',
    JSON.stringify({ email, message, createdAt: new Date().toISOString() })
  );

  return jsonResponse({ ok: true });
};
