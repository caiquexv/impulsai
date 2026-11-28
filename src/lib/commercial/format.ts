const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatCents = (amount: number | null) => amount === null ? "Não informado" : currency.format(amount / 100);
export const statusLabel = { YES: "Sim", NO: "Não", UNKNOWN: "Não informado" };

export function formatDate(value: string) {
  return value.slice(0, 10).split("-").reverse().join("/");
}
