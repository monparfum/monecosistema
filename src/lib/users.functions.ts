import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail, emails } from "@/lib/email.server";
import { env } from "@/lib/settings.server";

const ROLES = ["admin", "editor", "reviewer", "customer"] as const;
type Role = (typeof ROLES)[number];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function assertAdmin(supabase: Pick<typeof supabaseAdmin, "rpc">, userId: string) {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!data) throw new Error("Apenas administradores");
}

// Convite pelo painel: cria a conta (ou reaproveita a existente), dá o papel e manda o link para criar a senha.
// O link aponta para /definir-senha do próprio site (não depende da lista de redirecionamentos do Supabase).
// Devolve o link para o admin também poder mandar por WhatsApp.
export const inviteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { email: string; name?: string; role: string }) => {
    const email = String(d.email ?? "").trim().toLowerCase().slice(0, 200);
    if (!EMAIL.test(email)) throw new Error("E-mail inválido");
    if (!ROLES.includes(d.role as Role)) throw new Error("Papel inválido");
    return { email, name: String(d.name ?? "").trim().slice(0, 120), role: d.role as Role };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const site = env("SITE_URL").replace(/\/$/, "");
    if (!site) throw new Error("SITE_URL não configurado no servidor");

    // Conta nova = convite; conta que já existe = link de nova senha (mesma tela)
    let res = await supabaseAdmin.auth.admin.generateLink({ type: "invite", email: data.email, options: { data: { full_name: data.name } } });
    let type: "invite" | "recovery" = "invite";
    if (res.error && /already|registered|exists/i.test(res.error.message)) {
      res = await supabaseAdmin.auth.admin.generateLink({ type: "recovery", email: data.email });
      type = "recovery";
    }
    if (res.error || !res.data.user) throw new Error(res.error?.message ?? "Não foi possível criar o acesso");
    const user = res.data.user;

    const { error: roleErr } = await supabaseAdmin.from("user_roles").upsert({ user_id: user.id, role: data.role }, { onConflict: "user_id,role", ignoreDuplicates: true });
    if (roleErr) throw new Error(`Conta criada, mas o papel não foi gravado: ${roleErr.message}`);
    if (data.name) await supabaseAdmin.from("profiles").update({ full_name: data.name }).eq("id", user.id);

    const link = `${site}/definir-senha?token_hash=${encodeURIComponent(res.data.properties.hashed_token)}&type=${type}`;
    const m = emails.invite(data.name, link);
    await sendEmail(data.email, m.subject, m.html);
    return { link, existing: type === "recovery" };
  });
