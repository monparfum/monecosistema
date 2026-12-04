import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { supabase } from "@/integrations/supabase/client";

// Destino do link de convite (e de nova senha): confirma o link, a pessoa cria a senha e entra
export const Route = createFileRoute("/definir-senha")({
  validateSearch: (s) => z.object({ token_hash: z.string().optional(), type: z.enum(["invite", "recovery"]).optional() }).parse(s),
  head: () => ({ meta: [{ title: "Criar senha — Mon Parfum" }, { name: "robots", content: "noindex" }] }),
  component: DefinirSenha,
});

function DefinirSenha() {
  const { token_hash, type } = Route.useSearch();
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token_hash || !type) return setState("invalid");
    supabase.auth.verifyOtp({ token_hash, type }).then(({ error }) => setState(error ? "invalid" : "ready"));
  }, [token_hash, type]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return toast.error("Use pelo menos 8 caracteres");
    if (password !== confirm) return toast.error("As senhas não são iguais");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) { setBusy(false); return toast.error(error.message); }
    toast.success("Senha criada. Bem-vinda!");
    const { data } = await supabase.auth.getUser();
    const { data: roles } = data.user ? await supabase.from("user_roles").select("role").eq("user_id", data.user.id) : { data: [] };
    navigate({ to: roles?.some((r) => r.role !== "customer") ? "/admin/modulos" : "/conta" });
  };

  const input = "w-full bg-transparent border border-border px-3 py-3";
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-md px-6 py-20">
        <h1 className="font-display text-4xl mb-6">Criar sua senha</h1>
        {state === "checking" ? <p className="text-muted-foreground">Conferindo o link…</p>
          : state === "invalid" ? <p className="text-sm">Este link expirou ou já foi usado. Peça um novo convite para quem te deu o acesso.</p>
          : (
            <form onSubmit={submit} className="space-y-4">
              <label className="block space-y-1"><span className="eyebrow">Nova senha</span>
                <input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} className={input} /></label>
              <label className="block space-y-1"><span className="eyebrow">Repita a senha</span>
                <input type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} /></label>
              <button disabled={busy} className="bg-foreground text-background px-6 py-3 text-sm w-full disabled:opacity-50">{busy ? "Salvando…" : "Criar senha e entrar"}</button>
            </form>
          )}
      </main>
      <SiteFooter />
    </div>
  );
}
