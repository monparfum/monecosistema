import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { catalogQuery, Honeypot, isFree, useCatalog, type ShopProduct } from "@/components/mon/ui";
import { claimFreeCourse } from "@/lib/leads.functions";
import { lines } from "@/lib/site-content";

// Landing page de curso gratuito, para divulgar em redes sociais e anúncios: sem menu do site,
// só a apresentação do curso (foto, prévia em vídeo, o que aprende) e o cadastro que libera o acesso.
export const Route = createFileRoute("/gratis/$slug")({
  loader: async ({ context, params }) => {
    const catalog = await context.queryClient.ensureQueryData(catalogQuery).catch(() => []);
    const p = catalog.find((x) => x.slug === params.slug);
    if (!isFree(p)) throw notFound();
    return { title: p!.details.seoTitle || `${p!.name} — curso gratuito`, description: p!.details.seoDesc || p!.details.sub || p!.description, image: p!.image_url, oculto: !!p!.details.oculto };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.title ?? "Curso gratuito"} | MON PARFUM` },
      ...(loaderData?.description ? [{ name: "description", content: loaderData.description }, { property: "og:description", content: loaderData.description }] : []),
      { property: "og:title", content: loaderData?.title ?? "Curso gratuito" },
      { property: "og:type", content: "website" },
      ...(loaderData?.oculto ? [{ name: "robots", content: "noindex" }] : []),
      ...(loaderData?.image ? [{ property: "og:image", content: loaderData.image }] : []),
    ],
  }),
  notFoundComponent: () => (
    <div className="mon m-page"><main className="m-wrap"><section className="m-sec">
      <h1>Página não encontrada</h1>
      <div className="m-ctas"><Link to="/cursos" className="m-btn">Ver os cursos da MON</Link></div>
    </section></main></div>
  ),
  component: Landing,
});

// Só YouTube, Vimeo e arquivo de vídeo: o link vem do painel, mas nunca vira iframe de endereço qualquer
export function previewEmbed(url: string): { kind: "iframe" | "file"; src: string } | null {
  const yt = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) return { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${yt[1]}?rel=0` };
  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeo) return { kind: "iframe", src: `https://player.vimeo.com/video/${vimeo[1]}?title=0&byline=0&portrait=0&dnt=1` };
  if (/^https:\/\/[^\s"<>]+\.(mp4|webm)(\?|#|$)/i.test(url)) return { kind: "file", src: url };
  return null;
}

function Landing() {
  const { slug } = Route.useParams();
  const p = useCatalog().bySlug(slug);
  if (!p) return null;
  const d = p.details;
  const aprende = lines(d.aprende ?? "");
  const video = d.previa ? previewEmbed(d.previa) : null;

  return (
    <div className="mon m-page">
      <header className="m-wrap" style={{ paddingTop: "1.6rem", display: "flex", justifyContent: "center" }}>
        <Link to="/" aria-label="MON PARFUM — página inicial">
          <img src="/logo-mon.png" alt="MON Parfum" width={707} height={418} style={{ height: 56, width: "auto", display: "block" }} />
        </Link>
      </header>
      <main className="m-wrap">
        <section className="m-sec">
          <div className="m-top" style={{ alignItems: "start" }}>
            <div>
              <div className="m-kick">Curso gratuito{d.formato ? ` · ${d.formato}` : ""}</div>
              <h1 style={{ fontSize: "clamp(2rem, 4.6vw, 3.4rem)", lineHeight: 1.08 }}>{p.name}</h1>
              {d.dor && <p className="m-lead" style={{ marginTop: "1.2rem", fontFamily: "var(--m-serif)", fontStyle: "italic", fontSize: "1.35rem" }}>{d.dor}</p>}
              {(d.sub || p.description) && <p style={{ marginTop: "1rem" }}>{d.sub || p.description}</p>}
              <SignupForm p={p} />
            </div>
            <div style={{ display: "grid", gap: "1.2rem" }}>
              {video ? (
                <div style={{ position: "relative", aspectRatio: "16 / 9", background: "#000", borderRadius: "var(--m-r-lg)", overflow: "hidden" }}>
                  {video.kind === "iframe"
                    ? <iframe src={video.src} title={`Prévia: ${p.name}`} loading="lazy" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} />
                    : <video src={video.src} controls preload="metadata" poster={p.image_url ?? undefined} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />}
                </div>
              ) : p.image_url ? (
                <img src={p.image_url} alt={p.name} style={{ width: "100%", borderRadius: "var(--m-r-lg)", objectFit: "cover", maxHeight: 520 }} />
              ) : null}
              {video && p.image_url && <img src={p.image_url} alt={p.name} loading="lazy" style={{ width: "100%", borderRadius: "var(--m-r-lg)", objectFit: "cover", maxHeight: 360 }} />}
            </div>
          </div>
        </section>

        {(aprende.length > 0 || d.prereq) && (
          <section className="m-sec">
            <h2>O que você vai aprender</h2>
            {aprende.length > 0 && <ul className="m-clean" style={{ maxWidth: "70ch" }}>{aprende.map((a) => <li key={a}>{a}</li>)}</ul>}
            {d.prereq && <p style={{ marginTop: "1.2rem" }}><b>Pré-requisito:</b> {d.prereq}</p>}
            <div className="m-ctas"><a href="#cadastro" className="m-btn">Quero o curso gratuito</a></div>
          </section>
        )}
      </main>
      <footer className="m-wrap" style={{ padding: "2rem 0 3rem" }}>
        <p className="m-small">MON PARFUM · <Link to="/politicas/$doc" params={{ doc: "privacidade" }}>Política de Privacidade</Link></p>
      </footer>
    </div>
  );
}

// Cadastro: vira lead no CRM e o acesso chega por e-mail (conta criada na área de membros)
function SignupForm({ p }: { p: ShopProduct }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get("website")) return; // armadilha para robôs
    const take = (k: string) => String(fd.get(k) ?? "").trim();
    setState("sending");
    try {
      await claimFreeCourse({ data: { productId: p.id, name: take("name"), email: take("email"), phone: take("phone") } });
      setState("sent");
    } catch (err) {
      toast.error((err as Error).message);
      setState("idle");
    }
  };
  return (
    <div className="m-buy" id="cadastro">
      <div className="m-price">Acesso gratuito</div>
      {state === "sent" ? (
        <p className="m-note" style={{ marginTop: "1rem" }} role="status"><b>Pronto!</b> Enviamos o acesso para o seu e-mail. Abra a mensagem, crie sua senha e comece o curso na área do aluno. Não chegou em 5 minutos? Confira o spam.</p>
      ) : (
        <form className="m-form" onSubmit={submit} style={{ position: "relative", marginTop: "1rem" }}>
          <Honeypot />
          <div><label htmlFor="fc-name">Nome</label><input id="fc-name" name="name" required minLength={2} maxLength={120} autoComplete="name" /></div>
          <div><label htmlFor="fc-email">E-mail</label><input id="fc-email" name="email" type="email" required maxLength={200} autoComplete="email" /></div>
          <div><label htmlFor="fc-phone">WhatsApp</label><input id="fc-phone" name="phone" type="tel" maxLength={40} autoComplete="tel" /></div>
          <div><button className="m-btn" disabled={state === "sending"}>{state === "sending" ? "Liberando…" : "Quero o curso gratuito"}</button></div>
          <p className="m-small">O acesso chega no e-mail informado. Ao enviar, você concorda com a nossa <Link to="/politicas/$doc" params={{ doc: "privacidade" }}>Política de Privacidade</Link>.</p>
        </form>
      )}
    </div>
  );
}
