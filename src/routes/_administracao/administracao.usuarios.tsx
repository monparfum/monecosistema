import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/module-shell";
import { SkeletonRow } from "@/components/skeleton-row";
import { EmptyState } from "@/components/empty-state";
import { useState } from "react";
import { toast } from "sonner";
import { inviteUser, listUsers, updateUser, type AdminUserRow } from "@/lib/users.functions";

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

export const Route = createFileRoute("/_administracao/administracao/usuarios")({
  head: () => ({ meta: [{ title: "Usuários — Administração" }] }),
  component: Users,
});

function Users() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);

  const { data, isLoading, error } = useQuery({ queryKey: ["adm-users"], queryFn: () => listUsers() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["adm-users"] });

  const sendLink = useMutation({
    mutationFn: (u: AdminUserRow) => inviteUser({ data: { email: u.email, name: u.name, role: u.roles[0] ?? "customer" } }).then((r) => ({ id: u.id, url: r.link })),
    onSuccess: (r) => { setLink(r); toast.success("Link de senha enviado por e-mail"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = (data ?? []).filter((u) => !q || `${u.name} ${u.email} ${u.phone}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-8 max-w-[1400px]">
      <PageHeader eyebrow="Administração" title="Usuários" description="Toda pessoa com conta. Convide, edite nome, e-mail, WhatsApp e papéis, ou mande um link para criar nova senha." />
      <InviteForm onDone={refresh} />
      <div className="border-y border-border py-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, e-mail ou WhatsApp…" className="w-full bg-transparent border border-border px-3 py-2 text-sm" />
      </div>
      {isLoading ? (
        <div className="divide-y divide-border border-y border-border">
          {Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={3} />)}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{(error as Error).message}</p>
      ) : filtered.length === 0 ? (
        <EmptyState title="Nenhum usuário." />
      ) : (
        <div className="border-y border-border divide-y divide-border">
          {filtered.map((u) => (
            <div key={u.id} className="py-5 space-y-3">
              <div className="grid gap-4 md:grid-cols-[1.6fr_1.4fr_auto] items-center">
                <div className="min-w-0">
                  <div className="font-display text-lg">{u.name || "Sem nome"}</div>
                  <div className="text-sm truncate">{u.email}</div>
                  <div className="text-xs text-muted-foreground">{u.phone || "Sem WhatsApp"} · desde {new Date(u.createdAt).toLocaleDateString("pt-BR")} · {u.lastSignIn ? `último acesso ${new Date(u.lastSignIn).toLocaleDateString("pt-BR")}` : "nunca entrou"}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {u.roles.length ? u.roles.map((r) => <span key={r} className="eyebrow px-2.5 py-1 border border-foreground">{ROLE_LABEL[r]?.split(" (")[0] ?? r}</span>) : <span className="text-xs text-muted-foreground">sem papel</span>}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setEditing(editing === u.id ? null : u.id)} className="border border-foreground px-3 py-2 text-xs">{editing === u.id ? "Fechar" : "Editar"}</button>
                  <button onClick={() => sendLink.mutate(u)} disabled={sendLink.isPending} className="border border-border px-3 py-2 text-xs disabled:opacity-40">Link de senha</button>
                </div>
              </div>
              {link?.id === u.id && (
                <div className="flex gap-2">
                  <input readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Link de senha" className="flex-1 min-w-0 bg-transparent border border-border px-3 py-2 text-xs" />
                  <button type="button" className="border border-foreground px-3 text-xs" onClick={() => navigator.clipboard.writeText(link.url).then(() => toast.success("Link copiado"), () => toast.error("Copie manualmente"))}>Copiar</button>
                </div>
              )}
              {editing === u.id && <EditUser u={u} onDone={() => { setEditing(null); refresh(); }} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EditUser({ u, onDone }: { u: AdminUserRow; onDone: () => void }) {
  const [roles, setRoles] = useState<string[]>(u.roles);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await updateUser({ data: { id: u.id, email: String(f.get("email")), name: String(f.get("name") ?? ""), phone: String(f.get("phone") ?? ""), roles } });
      toast.success("Usuário atualizado");
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "w-full bg-transparent border border-border px-3 py-2 text-sm";
  return (
    <form onSubmit={submit} className="border border-border p-4 space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-xs space-y-1"><span>Nome</span><input name="name" defaultValue={u.name} maxLength={120} className={field} /></label>
        <label className="text-xs space-y-1"><span>E-mail (login)</span><input name="email" type="email" required defaultValue={u.email} className={field} /></label>
        <label className="text-xs space-y-1"><span>WhatsApp</span><input name="phone" type="tel" defaultValue={u.phone} maxLength={40} className={field} /></label>
      </div>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="text-xs mb-1">Papéis</legend>
        {ALL_ROLES.map((r) => (
          <label key={r} className="flex items-center gap-2 text-sm border border-border px-3 py-2 cursor-pointer has-[:checked]:border-foreground">
            <input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} />
            {ROLE_LABEL[r]}
          </label>
        ))}
      </fieldset>
      <p className="text-[11px] text-muted-foreground">Trocar o e-mail muda o login da pessoa na hora. A senha continua a mesma.</p>
      <button disabled={busy} className="bg-foreground text-background px-5 py-2 text-xs uppercase tracking-[0.15em] disabled:opacity-50">{busy ? "Salvando…" : "Salvar"}</button>
    </form>
  );
}
