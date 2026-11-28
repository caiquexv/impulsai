import Link from "next/link";
import { LineChart } from "lucide-react";
import { OwnerNavigation } from "@/components/owner-navigation";
import { OwnerContent } from "@/components/owner-content";
import { requireOwner } from "@/lib/supabase/session";
import { getCommercialContext } from "@/lib/commercial/restaurants";

export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const { client, user } = await requireOwner();
  const complete = Boolean(await getCommercialContext(client, user.id));
  return <OwnerContent>
    <header className="owner-header">
      <div className="shell flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-4">
        <Link href={complete ? "/painel" : "/onboarding"} className="brand">
          <span className="brand-icon"><LineChart size={19} aria-hidden /></span>ImpulsAÍ
        </Link>
        <OwnerNavigation complete={complete} />
      </div>
    </header>
    {children}
  </OwnerContent>;
}
