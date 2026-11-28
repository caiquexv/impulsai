import "server-only";

import { partnerProfile, type PartnerProfile } from "./contracts";
import { demoPartnerIds, isDemoPartner } from "./demo-scenarios";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

export interface PartnerDataProvider {
  listPartners(): Promise<PartnerProfile[]>;
  getPartnerProfile(id: string): Promise<PartnerProfile | null>;
}

export class MockPartnerDataProvider implements PartnerDataProvider {
  constructor(private readonly client: ReturnType<typeof createSupabaseServerClient>) {}

  /** Somente os três cenários da demonstração, na ordem definida. Os demais registros permanecem no banco. */
  async listPartners() {
    const { data, error } = await this.client.from("demo_partner_restaurants")
      .select("*").eq("synthetic", true).order("name");
    if (error) throw new Error("Catálogo indisponível.");
    const partners = partnerProfile.array().parse(data).filter((partner) => isDemoPartner(partner.id));
    return partners.sort((a, b) => demoPartnerIds.indexOf(a.id as never) - demoPartnerIds.indexOf(b.id as never));
  }

  async getPartnerProfile(id: string) {
    if (!isDemoPartner(id)) return null;
    const { data, error } = await this.client.from("demo_partner_restaurants")
      .select("*").eq("synthetic", true).eq("id", id).maybeSingle();
    if (error) throw new Error("Catálogo indisponível.");
    return data ? partnerProfile.parse(data) : null;
  }
}
