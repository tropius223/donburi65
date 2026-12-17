import Stripe from 'stripe';
import { Redis } from '@upstash/redis/cloudflare';
import { verifyGoogleEmail } from '../_lib/auth';

// Env型をファイル内で直接定義（env.d.tsに依存しない形）
interface Env {
  STRIPE_SECRET_KEY: string;
  VITE_STRIPE_PRICE_ID: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

// PagesFunctionの代わりに引数の型を明示的に定義
export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  const stripeKey = env.STRIPE_SECRET_KEY;
  const redisUrl = env.UPSTASH_REDIS_REST_URL;
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN;

  if (!stripeKey || !redisUrl || !redisToken) {
    return new Response(JSON.stringify({ error: 'Server configuration error.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const stripe = new Stripe(stripeKey, {
    apiVersion: '2026-02-25.clover', // SDKが要求するバージョンに変更
    httpClient: Stripe.createFetchHttpClient(),
  });

  const redis = new Redis({
    url: redisUrl,
    token: redisToken,
  });

  try {
    const email = await verifyGoogleEmail(request, env);
    if (!email) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const body = await request.json().catch(() => ({})) as { forceRefresh?: boolean };
    const forceRefresh = body.forceRefresh === true;

    // forceRefreshの簡易レート制限（1分あたり3回まで）
    if (forceRefresh) {
      const rlKey = `rl_force_${email}`;
      const count = await redis.incr(rlKey);
      if (count === 1) await redis.expire(rlKey, 60);
      if (count > 3) {
        return new Response(JSON.stringify({ error: 'Too many requests' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '60' }
        });
      }
    }

    const cacheKey = `sub_status_${email}`;

    if (!forceRefresh) {
      const cachedStatus = await redis.get<string>(cacheKey);
      if (cachedStatus !== null) {
        return new Response(JSON.stringify({ isSubscribed: cachedStatus === 'active', fromCache: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    const customers = await stripe.customers.list({
      email: email,
      expand: ['data.subscriptions'],
    });

    let isSubscribed = false;

    for (const customer of customers.data) {
      const subscriptions = customer.subscriptions?.data || [];
      if (subscriptions.some(sub => sub.status === 'active' || sub.status === 'trialing')) {
        isSubscribed = true;
        break;
      }
    }

    await redis.set(cacheKey, isSubscribed ? 'active' : 'inactive', { ex: 21600 });

    return new Response(JSON.stringify({ isSubscribed, fromCache: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error: any) {
    console.error('Subscription check error:', error.message);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};