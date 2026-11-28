import { redirect } from "next/navigation";
import { DeliveryHistory } from "@/components/delivery-history";
import { ProfileForm } from "@/components/profile-form";
import { requireOwner } from "@/lib/supabase/session";
import { getCommercialContext } from "@/lib/commercial/restaurants";

export default async function RestaurantPage() {
  const { client, user } = await requireOwner();
  const context = await getCommercialContext(client, user.id);
  if (!context) redirect("/onboarding");

  return <main className="shell workspace max-w-4xl!">
    <div className="page-heading">
      <p className="eyebrow">{context.imported ? "Origem: integração simulada" : "Origem: cadastro manual"}</p>
      <h1>Meu restaurante</h1>
      <p>{context.imported ? "Atualize as informações que você declara. O histórico sintético importado fica preservado." : "Atualize os dados comerciais do seu restaurante."}</p>
    </div>
    <div className="space-y-5">
      <ProfileForm key={context.updatedAt} initial={context.profile} legacyBenefits={context.legacyBenefits}
        journey={{ mode: "edit", updatedAt: context.updatedAt }} />
      {context.imported && <DeliveryHistory partner={context.imported} />}
    </div>
  </main>;
}
