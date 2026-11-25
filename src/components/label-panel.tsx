import { useState } from "react";
import { toast } from "sonner";
import { buyShippingLabel, printShippingLabel, quoteLabel } from "@/lib/shipping.functions";
import { formatBRL } from "@/lib/format";

const btn = "border border-foreground px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-foreground hover:text-background transition-colors disabled:opacity-40";
const field = "w-full bg-transparent border border-border px-2 py-2 text-sm";

// Abre a aba já no clique (depois de esperar o servidor o navegador bloqueia como pop-up) e só então manda o PDF para ela
export async function openPdf(getUrl: () => Promise<string | null>) {
  const w = window.open("", "_blank");
  try {
    const url = await getUrl();
    if (!url) throw new Error("O Melhor Envio ainda não liberou o PDF. Clique em Imprimir etiqueta em alguns segundos.");
    if (w) { w.opener = null; w.location.href = url; } else window.location.href = url;
  } catch (e) {
    w?.close();
    throw e;
  }
}

export function PrintLabelButton({ orderId, className = btn }: { orderId: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={className} disabled={busy} onClick={async () => {
      setBusy(true);
      try { await openPdf(async () => (await printShippingLabel({ data: { orderId } })).url); }
      catch (e) { toast.error((e as Error).message); }
      finally { setBusy(false); }
    }}>{busy ? "Abrindo…" : "Imprimir etiqueta"}</button>
  );
}

type Quote = Awaited<ReturnType<typeof quoteLabel>>;
const BOX = [["length", "Comprimento (cm)"], ["width", "Largura (cm)"], ["height", "Altura (cm)"], ["weight", "Peso (kg)"]] as const;
type BoxKey = (typeof BOX)[number][0];

// Embalagens padrão da MON (medidas e peso máximo estimado passados pela Daniela em 11/2026)
// shortcut: Média e Pequena vieram com as mesmas medidas (só o peso muda); corrigir aqui quando a MON confirmar
const CAIXAS: { nome: string; cabe: string; box: Record<BoxKey, string> }[] = [
  { nome: "Pequena", cabe: "Somente perfume e coisas leves", box: { length: "19.5", width: "17", height: "7.5", weight: "0.5" } },
  { nome: "Média", cabe: "Uma caixa grande e uma baixa, ou duas baixas, ou uma pequena e uma baixa", box: { length: "19.5", width: "17", height: "7.5", weight: "2" } },
  { nome: "Grande", cabe: "2 caixas grandes, 1 pequena e uma baixa", box: { length: "40", width: "40", height: "30", weight: "3.5" } },
];

// Etiqueta do pedido: confere a caixa, cota as transportadoras, compra e abre o PDF
export function LabelPanel({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const [box, setBox] = useState<Record<BoxKey, string>>({ length: "", width: "", height: "", weight: "" });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [service, setService] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const filled = BOX.every(([k]) => box[k].trim());
  const boxInput = () => (filled ? { length: +box.length.replace(",", "."), width: +box.width.replace(",", "."), height: +box.height.replace(",", "."), weight: +box.weight.replace(",", ".") } : null);
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const cotar = () => guard(async () => {
    const q = await quoteLabel({ data: { orderId, box: boxInput() } });
    setQuote(q);
    setBox({ length: String(q.box.length), width: String(q.box.width), height: String(q.box.height), weight: String(q.box.weight) });
    setService(q.options.some((o) => o.serviceId === q.paidServiceId) ? q.paidServiceId : q.options[0].serviceId);
  });

  const chosen = quote?.options.find((o) => o.serviceId === service);
  const comprar = () => chosen && confirm(`Comprar a etiqueta ${chosen.name} por ${formatBRL(chosen.priceCents)}? O valor sai do saldo da carteira do Melhor Envio.`) && guard(async () => {
    let bought = false;
    try {
      await openPdf(async () => {
        const r = await buyShippingLabel({ data: { orderId, box: boxInput(), serviceId: chosen.serviceId, serviceName: chosen.name } });
        bought = true;
        return r.labelUrl;
      });
      toast.success("Etiqueta comprada — PDF aberto para imprimir");
    } finally {
      if (bought) onDone();
    }
  });

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Todos os itens do pedido vão em uma caixa só. Confira as medidas e o peso da caixa que você vai usar (em branco = soma dos produtos).</p>
      <div className="flex gap-2 flex-wrap" role="group" aria-label="Embalagens da MON">
        {CAIXAS.map((c) => (
          <button key={c.nome} type="button" className="border border-border px-3 py-2 text-xs hover:border-foreground" title={c.cabe}
            onClick={() => { setBox(c.box); setQuote(null); }}>
            <b>{c.nome}</b> · {c.box.length}×{c.box.width}×{c.box.height} cm · {c.box.weight} kg
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">O peso da embalagem é o máximo estimado. Se pesou a caixa, troque pelo peso real.</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {BOX.map(([k, label]) => (
          <label key={k} className="block text-[11px] text-muted-foreground space-y-1">{label}
            <input className={field} inputMode="decimal" value={box[k]} placeholder="auto" onChange={(e) => { setBox({ ...box, [k]: e.target.value }); setQuote(null); }} />
          </label>
        ))}
      </div>
      {!quote ? (
        <button type="button" className={btn} disabled={busy || (!filled && BOX.some(([k]) => box[k].trim()))} onClick={cotar}>{busy ? "Cotando…" : "Cotar etiqueta"}</button>
      ) : (
        <>
          <fieldset className="border border-border divide-y divide-border">
            <legend className="sr-only">Transportadora</legend>
            {quote.options.map((o) => (
              <label key={o.serviceId} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer">
                <input type="radio" name="label-service" checked={service === o.serviceId} onChange={() => setService(o.serviceId)} />
                <span className="flex-1">{o.name}{o.serviceId === quote.paidServiceId ? " · escolhido pelo cliente" : ""}{o.days ? ` · ${o.days} dia(s)` : ""}</span>
                <b>{formatBRL(o.priceCents)}</b>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">O cliente pagou {formatBRL(quote.paidShippingCents)} de frete.</p>
          <button type="button" className={btn} disabled={busy || !chosen} onClick={comprar}>{busy ? "Comprando…" : `Comprar e imprimir etiqueta${chosen ? ` (${formatBRL(chosen.priceCents)})` : ""}`}</button>
        </>
      )}
    </div>
  );
}
