import { NextResponse } from "next/server";
import { partnerId } from "@/lib/commercial/contracts";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";
import { getRequestSession } from "@/lib/supabase/session";

export async function GET(_request: Request, { params }: { params: Promise<{ partnerId: string }> }) {
  try {
    const { client, user } = await getRequestSession();
    if (!user) return NextResponse.json({ error: "Sessão necessária." }, { status: 401 });
    const id = partnerId.safeParse((await params).partnerId);
    if (!id.success) return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
    const partner = await new MockPartnerDataProvider(client).getPartnerProfile(id.data);
    if (!partner) return NextResponse.json({ error: "Restaurante não encontrado." }, { status: 404 });
    return NextResponse.json({ partner });
  } catch {
    return NextResponse.json({ error: "Catálogo indisponível." }, { status: 503 });
  }
}
