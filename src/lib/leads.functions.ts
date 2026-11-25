import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail, emails } from "@/lib/email.server";
import { env } from "@/lib/settings.server";
import { notifyOrder, syncProduct } from "@/lib/members.server";
import type { Json } from "@/integrations/supabase/types";

export const LEAD_KINDS = ["quiz", "atelier", "corporativo", "contato", "newsletter"] as const;
type LeadKind = (typeof LEAD_KINDS)[number];

const ORIGIN: Record<LeadKind, string> = { quiz: "Quiz", atelier: "Atelier Privé", corporativo: "Corporativo", contato: "Contato", newsletter: "Newsletter" };
const LABEL: Record<string, string> = {
  empresa: "Empresa", cidade: "Cidade", data_prevista: "Data prevista", participantes: "Participantes",
  tipo_evento: "Tipo de evento", mensagem: "Mensagem", assunto: "Assunto",
};
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Formulários públicos do site: valida, limita repetição e avisa a equipe (newsletter/quiz não avisam)
export const submitLead = createServerFn({ method: "POST" })
  .inputValidator((d: { kind: string; name?: string; email: string; phone?: string; payload?: Record<string, unknown> }) => {
    if (!LEAD_KINDS.includes(d.kind as LeadKind)) throw new Error("Formulário inválido");
    const email = String(d.email ?? "").trim().toLowerCase().slice(0, 200);
    if (!EMAIL.test(email)) throw new Error("E-mail inválido");
    const payload: Record<string, Json> = {};
    for (const [k, v] of Object.entries(d.payload ?? {}).slice(0, 30)) {
      if (!/^[a-z_]{1,40}$/.test(k)) continue;
      if (typeof v === "string" && v.trim()) payload[k] = v.trim().slice(0, 2000);
      else if (typeof v === "number" || typeof v === "boolean") payload[k] = v;
      else if (v && typeof v === "object") payload[k] = JSON.parse(JSON.stringify(v).slice(0, 4000)) as Json;
    }
    return {
      kind: d.kind as LeadKind, email, payload,
      name: String(d.name ?? "").trim().slice(0, 120) || null,
      phone: String(d.phone ?? "").trim().slice(0, 40) || null,
    };
  })
  .handler(async ({ data }) => {
    // Quiz manda duas etapas com o mesmo quiz_id (cadastro e resultado): a segunda completa o lead da primeira.
    // Só vale para o mesmo e-mail e nas últimas 24 h; fora disso entra como lead novo.
    const quizId = data.kind === "quiz" && typeof data.payload.quiz_id === "string" ? data.payload.quiz_id : null;
    if (quizId) {
      const { data: prev } = await supabaseAdmin.from("leads").select("id, payload")
        .eq("kind", "quiz").eq("email", data.email).eq("payload->>quiz_id", quizId)
        .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString())
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (prev) {
        const old = prev.payload && typeof prev.payload === "object" && !Array.isArray(prev.payload) ? prev.payload : {};
        const { error } = await supabaseAdmin.from("leads").update({ payload: { ...old, ...data.payload } }).eq("id", prev.id);
        if (error) throw new Error("Não foi possível enviar");
        return { ok: true };
      }
    }

    // Anti-spam: no máximo 5 envios do mesmo e-mail em 10 minutos
    const { count } = await supabaseAdmin.from("leads").select("id", { count: "exact", head: true })
      .ilike("email", data.email).gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
    if ((count ?? 0) >= 5) throw new Error("Muitos envios. Tente novamente em alguns minutos.");

    const company = typeof data.payload.empresa === "string" ? data.payload.empresa.slice(0, 120) : null;
    const { data: lead, error } = await supabaseAdmin.from("leads")
      .insert({ kind: data.kind, name: data.name, email: data.email, phone: data.phone, company, payload: data.payload })
      .select("id").single();
    if (error) throw new Error("Não foi possível enviar");

    if (data.kind !== "newsletter" && data.kind !== "quiz") {
      const { data: c } = await supabaseAdmin.from("company_settings").select("email").eq("singleton", true).maybeSingle();
      if (c?.email) {
        const site = env("SITE_URL").replace(/\/$/, "");
        const fields: [string, string][] = [["Nome", data.name ?? "—"], ["E-mail", data.email], ["WhatsApp", data.phone ?? "—"],
          ...Object.entries(data.payload).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [LABEL[k] ?? k, String(v)] as [string, string])];
        const m = emails.newLead(ORIGIN[data.kind], fields, site ? (data.kind === "corporativo" ? `${site}/crm/leads/${lead.id}` : `${site}/marketing/contatos`) : null);
        await sendEmail(c.email, m.subject, m.html);
      }
    }
    return { ok: true };
  });

// Curso gratuito (produto digital marcado como "gratuito"): registra o lead no CRM e libera o curso na
// área de membros pelo mesmo caminho de uma venda (conta criada + e-mail de acesso), sem pagamento.
export const claimFreeCourse = createServerFn({ method: "POST" })
  .inputValidator((d: { productId: string; name: string; email: string; phone?: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(d.productId))) throw new Error("Curso inválido");
    const email = String(d.email ?? "").trim().toLowerCase().slice(0, 200);
    if (!EMAIL.test(email)) throw new Error("E-mail inválido");
    const name = String(d.name ?? "").trim().slice(0, 120);
    if (name.length < 2) throw new Error("Informe seu nome");
    return { productId: d.productId, email, name, phone: String(d.phone ?? "").trim().slice(0, 40) || null };
  })
  .handler(async ({ data }) => {
    const { data: p } = await supabaseAdmin.from("products")
      .select("id, name, active, coming_soon, delivery_type, member_course_ids, details").eq("id", data.productId).maybeSingle();
    const gratis = !!p && typeof p.details === "object" && p.details !== null && !Array.isArray(p.details) && p.details.gratis === true;
    if (!p || !p.active || p.coming_soon || p.delivery_type !== "digital" || !gratis || !p.member_course_ids.length) throw new Error("Este curso não está disponível gratuitamente");

    // Anti-spam: no máximo 5 envios do mesmo e-mail em 10 minutos (mesma regra dos outros formulários)
    const { count } = await supabaseAdmin.from("leads").select("id", { count: "exact", head: true })
      .ilike("email", data.email).gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
    if ((count ?? 0) >= 5) throw new Error("Muitos envios. Tente novamente em alguns minutos.");

    const { data: lead, error } = await supabaseAdmin.from("leads")
      .insert({ kind: "contato", name: data.name, email: data.email, phone: data.phone, payload: { assunto: `Curso gratuito: ${p.name}`, curso_gratuito: p.id } })
      .select("id").single();
    if (error) throw new Error("Não foi possível enviar");

    await syncProduct({ id: p.id, name: p.name, active: true, courseIds: p.member_course_ids }).catch((e) => console.error("[membros] sync produto gratuito", p.id, e));
    const ok = await notifyOrder({
      event: "order.paid",
      order: { id: lead.id, number: `GRATIS-${lead.id.slice(0, 8).toUpperCase()}`, amount_cents: 0, payment_method: null, paid_at: new Date().toISOString() },
      customer: { email: data.email, name: data.name, phone: data.phone },
      products: [{ id: p.id, name: p.name }],
    });
    if (!ok) throw new Error("Recebemos seu cadastro, mas o acesso não foi liberado agora. Nossa equipe envia por e-mail em breve.");
    return { ok: true };
  });
