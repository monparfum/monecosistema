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

export type AdminUserRow = { id: string; email: string; name: string; phone: string; createdAt: string; lastSignIn: string | null; roles: Role[] };

// Lista com e-mail e último acesso (só o servidor lê o cadastro de login)
export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminUserRow[]> => {
    await assertAdmin(context.supabase, context.userId);
    const users: { id: string; email?: string; created_at: string; last_sign_in_at?: string | null }[] = [];
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error(error.message);
      users.push(...data.users);
      if (data.users.length < 1000) break;
    }
    const [profiles, roles] = await Promise.all([
      supabaseAdmin.from("profiles").select("id, full_name, phone"),
      supabaseAdmin.from("user_roles").select("user_id, role"),
    ]);
    const prof = new Map((profiles.data ?? []).map((p) => [p.id, p]));
    const rmap = new Map<string, Role[]>();
    for (const r of roles.data ?? []) rmap.set(r.user_id, [...(rmap.get(r.user_id) ?? []), r.role as Role]);
    return users
      .map((u) => ({ id: u.id, email: u.email ?? "", name: prof.get(u.id)?.full_name ?? "", phone: prof.get(u.id)?.phone ?? "", createdAt: u.created_at, lastSignIn: u.last_sign_in_at ?? null, roles: rmap.get(u.id) ?? [] }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

// Editar: nome, WhatsApp, e-mail de login e papéis (sem tirar o próprio admin, para ninguém se trancar fora)
export const updateUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; email: string; name: string; phone: string; roles: string[] }) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(d.id))) throw new Error("Usuário inválido");
    const email = String(d.email ?? "").trim().toLowerCase().slice(0, 200);
    if (!EMAIL.test(email)) throw new Error("E-mail inválido");
    const roles = Array.isArray(d.roles) ? [...new Set(d.roles)] : [];
    if (roles.some((r) => !ROLES.includes(r as Role))) throw new Error("Papel inválido");
    return { id: d.id, email, name: String(d.name ?? "").trim().slice(0, 120), phone: String(d.phone ?? "").trim().slice(0, 40), roles: roles as Role[] };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.id === context.userId && !data.roles.includes("admin")) throw new Error("Você não pode tirar o seu próprio acesso de administrador");
    const { data: cur, error: getErr } = await supabaseAdmin.auth.admin.getUserById(data.id);
    if (getErr || !cur.user) throw new Error("Usuário não encontrado");
    if ((cur.user.email ?? "").toLowerCase() !== data.email) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.id, { email: data.email, email_confirm: true });
      if (error) throw new Error(/already|registered|exists/i.test(error.message) ? "Já existe outra conta com esse e-mail" : error.message);
    }
    const { error: pErr } = await supabaseAdmin.from("profiles").update({ full_name: data.name, phone: data.phone || null }).eq("id", data.id);
    if (pErr) throw new Error(pErr.message);
    const del = supabaseAdmin.from("user_roles").delete().eq("user_id", data.id);
    const { error: dErr } = await (data.roles.length ? del.not("role", "in", `(${data.roles.join(",")})`) : del);
    if (dErr) throw new Error(dErr.message);
    if (data.roles.length) {
      const { error } = await supabaseAdmin.from("user_roles").upsert(data.roles.map((role) => ({ user_id: data.id, role })), { onConflict: "user_id,role", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });
