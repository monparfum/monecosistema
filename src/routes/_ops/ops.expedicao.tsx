import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/module-shell";
import { EmptyState } from "@/components/empty-state";
import { SkeletonRow } from "@/components/skeleton-row";
import { markShipped, syncOpenShipments } from "@/lib/shipping.functions";
import { PrintLabelButton } from "@/components/label-panel";
import { ORDER_STATUS } from "@/lib/format";
import { useEffect, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/_ops/ops/expedicao")({
  head: () => ({ meta: [{ title: "Expedição — Operações" }] }),
  component: OpsExpedicao,
});

function OpsExpedicao() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["ops-expedicao"],
    queryFn: async () => (await supabase
      .from("orders")
      .select("id, order_number, status, email, shipping_recipient, shipping_city, shipping_state, shipping_postal_code, shipping_service, shipping_service_id, shipping_label_id, shipping_label_url, tracking_code, created_at")
      .in("status", ["paid", "processing", "shipped"])
      .eq("requires_shipping", true)
      .order("created_at", { ascending: true })
    ).data ?? [],
  });

  // Ao abrir: puxa do Melhor Envio o que já foi postado/entregue (pedido muda de status e o cliente é avisado)
  const [synced, setSynced] = useState<string | null>(null);
  useEffect(() => {
    syncOpenShipments().then((r) => {
      if (r.checked) setSynced(`${r.checked} envio(s) conferido(s) no Melhor Envio${r.changed ? ` · ${r.changed} atualizado(s)` : ""}`);
      if (r.changed) qc.invalidateQueries({ queryKey: ["ops-expedicao"] });
    }).catch(() => setSynced("Não foi possível conferir o Melhor Envio agora."));
  }, [qc]);

  return (
    <div className="space-y-8 max-w-[1400px]">
      <PageHeader eyebrow="Operações" title="Expedição" description="Pedidos pagos, do mais antigo ao mais novo. 1) Gerar etiqueta: abre o pedido para conferir a caixa e comprar no Melhor Envio. 2) Enviar: marca como despachado e avisa o cliente por e-mail com o rastreio." />
      {synced && <p className="text-xs text-muted-foreground -mt-4" role="status">{synced}</p>}
      {isLoading ? (
        <div className="border-y border-border divide-y divide-border">
          {Array.from({ length: 3 }).map((_, i) => <SkeletonRow key={i} cols={3} />)}
        </div>
      ) : !data?.length ? (
        <EmptyState eyebrow="Sem envios" title="Nenhum pedido pronto para expedir." />
      ) : (
        <div className="border-y border-border divide-y divide-border">
          {data.map((o) => (
            <ExpedicaoRow key={o.id} order={o} onSaved={() => qc.invalidateQueries({ queryKey: ["ops-expedicao"] })} />
          ))}
        </div>
      )}
    </div>
  );
}

type ExpedicaoOrder = {
  id: string;
  order_number: string;
  status: string;
  shipping_recipient: string;
  shipping_city: string;
  shipping_state: string;
  shipping_postal_code: string;
  shipping_service: string | null;
  shipping_service_id: number | null;
  shipping_label_id: string | null;
  shipping_label_url: string | null;
  tracking_code: string | null;
  created_at: string;
};

const btn = "border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-foreground hover:text-background transition-colors disabled:opacity-40";

function ExpedicaoRow({ order, onSaved }: { order: ExpedicaoOrder; onSaved: () => void }) {
  const [code, setCode] = useState(order.tracking_code ?? "");

  const ship = useMutation({
    mutationFn: () => markShipped({ data: { orderId: order.id, trackingCode: code.trim() || undefined } }),
    onSuccess: (r) => { setCode(r.trackingCode); toast.success("Envio registrado — cliente avisado"); onSaved(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const markDelivered = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("orders").update({ status: "delivered" }).eq("id", order.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Entrega confirmada"); onSaved(); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="py-5 grid grid-cols-[1.2fr_1fr_1.4fr_auto] gap-6 items-center">
      <div>
        <div className="eyebrow">{new Date(order.created_at).toLocaleDateString("pt-BR")} · {ORDER_STATUS[order.status] ?? order.status}</div>
        <Link to="/ops/pedidos/$id" params={{ id: order.id }} className="font-display text-xl hover:underline">{order.order_number}</Link>
        <div className="text-xs text-muted-foreground mt-1">{order.shipping_recipient} · {order.shipping_city}/{order.shipping_state} · {order.shipping_postal_code}</div>
      </div>
      <div className="text-sm">
        <div>{order.shipping_service ?? "—"}</div>
        {order.shipping_label_id ? (
          <PrintLabelButton orderId={order.id} className="text-xs underline disabled:opacity-40" />
        ) : order.status !== "shipped" ? (
          <Link to="/ops/pedidos/$id" params={{ id: order.id }} className={`${btn} border-foreground mt-1 inline-block`}>Gerar etiqueta</Link>
        ) : null}
      </div>
      <div className="flex gap-2 items-center">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={order.shipping_label_id ? "Rastreio (automático)" : "Código de rastreio"}
          className="flex-1 bg-transparent border border-border px-3 py-2 text-sm"
        />
        <button
          onClick={() => ship.mutate()}
          disabled={ship.isPending || (!code.trim() && !order.shipping_label_id)}
          className={`${btn} border-foreground`}
        >
          {order.status === "shipped" ? "Atualizar" : "Enviar"}
        </button>
      </div>
      <div>
        {order.status === "shipped" && (
          <button onClick={() => markDelivered.mutate()} disabled={markDelivered.isPending} className={`${btn} border-border`}>Entregue</button>
        )}
      </div>
    </div>
  );
}
