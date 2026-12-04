import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/module-shell";
import { SkeletonRow } from "@/components/skeleton-row";
import { EmptyState } from "@/components/empty-state";
import { useState } from "react";
import { toast } from "sonner";
import { inviteUser } from "@/lib/users.functions";

const ROLE_LABEL: Record<string, string> = { admin: "Administrador (acesso total)", editor: "Editor (site e conteúdo)", reviewer: "Revisor", customer: "Cliente" };

// Convidar por e-mail: cria a conta com o papel escolhido e manda o link para a pessoa criar a senha
function InviteForm({ onDone }: { onDone: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const r = await inviteUser({ data: { email: String(f.get("email")), name: String(f.get("name") ?? ""), role: String(f.get("role")) } });
      setLink(r.link);
      toast.success(r.existing ? "Essa pessoa já tinha conta: papel liberado e link de nova senha enviado" : "Convite enviado por e-mail");
      e.currentTarget.reset();
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="border border-border p-5 space-y-3">
      <div className="eyebrow">Convidar usuário</div>
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1.2fr_1fr_1fr_auto] items-end">
        <label className="text-xs space-y-1"><span>E-mail</span><input name="email" type="email" required className="w-full bg-transparent border border-border px-3 py-2 text-sm" /></label>
        <label className="text-xs space-y-1"><span>Nome</span><input name="name" maxLength={120} className="w-full bg-transparent border border-border px-3 py-2 text-sm" /></label>
        <label className="text-xs space-y-1"><span>Papel</span>
          <select name="role" defaultValue="admin" className="w-full bg-transparent border border-border px-3 py-2 text-sm">
            {ALL_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select></label>
        <button disabled={busy} className="bg-foreground text-background px-5 py-2 text-xs uppercase tracking-[0.15em] disabled:opacity-50">{busy ? "Enviando…" : "Convidar"}</button>
      </form>
      <p className="text-[11px] text-muted-foreground">A pessoa recebe um e-mail com o link para criar a senha. O link vale 24 horas e só funciona uma vez.</p>
      {link && (
        <div className="space-y-1">
          <div className="text-xs">Link de acesso (para mandar também pelo WhatsApp):</div>
          <div className="flex gap-2">
            <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link de acesso" className="flex-1 min-w-0 bg-transparent border border-border px-3 py-2 text-xs" />
            <button type="button" className="border border-foreground px-3 text-xs" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copiado"), () => toast.error("Copie manualmente"))}>Copiar</button>
          </div>
        </div>
      )}
    </div>
  );
}

const ALL_ROLES = ["admin", "editor", "reviewer", "customer"] as const;
type Role = typeof ALL_ROLES[number];

export const Route = createFileRoute("/_administracao/administracao/usuarios")({
  head: () => ({ meta: [{ title: "Usuários — Administração" }] }),
  component: Users,
});

function Users() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["adm-users"],
    queryFn: async () => {
      const [profiles, roles] = await Promise.all([
        supabase.from("profiles").select("id, full_name, phone, created_at"),
        supabase.from("user_roles").select("id, user_id, role"),
      ]);
      const rmap = new Map<string, { role: Role; id: string }[]>();
      (roles.data ?? []).forEach((r) => {
        const arr = rmap.get(r.user_id) ?? [];
        arr.push({ role: r.role as Role, id: r.id });
        rmap.set(r.user_id, arr);
      });
      return (profiles.data ?? []).map((p) => ({
        ...p,
        roles: rmap.get(p.id) ?? [],
      }));
    },
  });

  const toggleRole = useMutation({
    mutationFn: async ({ userId, role, has }: { userId: string; role: Role; has: boolean }) => {
      if (has) {
        const { error } = await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", role);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("user_roles").insert({ user_id: userId, role });
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Papéis atualizados"); qc.invalidateQueries({ queryKey: ["adm-users"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = (data ?? []).filter((u) => !q || `${u.full_name ?? ""} ${u.phone ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-8 max-w-[1400px]">
      <PageHeader eyebrow="Administração" title="Usuários" description="Toda pessoa com conta. Clique nos papéis para conceder ou revogar." />
      <InviteForm onDone={() => qc.invalidateQueries({ queryKey: ["adm-users"] })} />
      <div className="border-y border-border py-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" className="w-full bg-transparent border border-border px-3 py-2 text-sm" />
      </div>
      {isLoading ? (
        <div className="divide-y divide-border border-y border-border">
          {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={3} />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState title="Nenhum usuário." />
      ) : (
        <div className="border-y border-border divide-y divide-border">
          {filtered.map((u) => {
            const roleSet = new Set(u.roles.map((r) => r.role));
            return (
              <div key={u.id} className="py-5 grid grid-cols-[1.4fr_2fr_auto] gap-6 items-center">
                <div>
                  <div className="font-display text-lg">{u.full_name || "Sem nome"}</div>
                  <div className="text-sm text-muted-foreground">{u.phone ?? "—"}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_ROLES.map((r) => {
                    const has = roleSet.has(r);
                    return (
                      <button
                        key={r}
                        onClick={() => toggleRole.mutate({ userId: u.id, role: r, has })}
                        disabled={toggleRole.isPending}
                        className={`eyebrow px-3 py-1.5 border transition-colors ${has ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"}`}
                      >
                        {r}
                      </button>
                    );
                  })}
                </div>
                <div className="eyebrow">{new Date(u.created_at).toLocaleDateString("pt-BR")}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
