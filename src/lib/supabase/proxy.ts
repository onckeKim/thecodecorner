import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/types/database";

/**
 * Refreshes the Supabase session cookie on every request and returns the user (if any).
 * Must run before any route reads the session, so expired access tokens are renewed.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const env = getPublicEnv();
  if (!env) return { response, userId: null as string | null, staffRoles: async () => [] as string[] };

  const supabase = createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getUser() validates the token with Supabase Auth (getSession() would trust the cookie).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Staff roles, looked up only for /admin requests (RLS lets users read their own roles).
  const staffRoles = async (): Promise<string[]> => {
    if (!user) return [];
    const { data } = await supabase.from("user_roles").select("role_id").eq("user_id", user.id).in("role_id", ["admin", "reviewer"]);
    return (data ?? []).map((r) => r.role_id);
  };

  return { response, userId: user?.id ?? null, staffRoles };
}
