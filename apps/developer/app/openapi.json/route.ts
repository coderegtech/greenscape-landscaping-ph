import { ApiError, api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';

// The documentation page's download. The API applies the access checks; the browser never holds the token.
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json(await api('/v1/developer/openapi', z.unknown()));
  } catch (err) {
    if (err instanceof ApiError) return new Response(null, { status: err.status });
    throw err;
  }
}
