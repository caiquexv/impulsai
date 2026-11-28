import { NextResponse } from "next/server";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";
import { getRequestSession } from "@/lib/supabase/session";

export async function GET() {
  try {
    const { client, user } = await getRequestSession();
    if (!user) return NextResponse.json({ error: "Sessão necessária." }, { status: 401 });
    const partners = await new MockPartnerDataProvider(client).listPartners();
    return NextResponse.json({ partners });
  } catch {
    return NextResponse.json({ error: "Catálogo indisponível." }, { status: 503 });
  }
}
