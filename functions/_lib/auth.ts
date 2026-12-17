// Googleトークンをサーバー側で検証し、メールアドレスを取得する共通処理
export interface AuthEnv {
  GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/**
 * Authorization: Bearer <Googleアクセストークン or IDトークン> を検証し、
 * 検証済みメールアドレスを返す。失敗時は null。
 */
export const verifyGoogleEmail = async (request: Request, env: AuthEnv): Promise<string | null> => {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  // JWT形式(ドット2つ)ならIDトークン、それ以外はアクセストークンとして検証
  const isIdToken = token.split('.').length === 3;
  const param = isIdToken ? 'id_token' : 'access_token';

  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?${param}=${encodeURIComponent(token)}`);
    if (!res.ok) return null;
    const info = await res.json() as {
      email?: string;
      email_verified?: string | boolean;
      aud?: string;
      azp?: string;
      exp?: string;
    };

    const expectedClientId = env.GOOGLE_CLIENT_ID || env.VITE_GOOGLE_CLIENT_ID;
    if (expectedClientId && info.aud !== expectedClientId && info.azp !== expectedClientId) return null;

    if (info.exp && Number(info.exp) * 1000 < Date.now()) return null;
    if (!info.email || String(info.email_verified) !== 'true') return null;
    return info.email.toLowerCase();
  } catch (e) {
    console.error('Token verification failed');
    return null;
  }
};
