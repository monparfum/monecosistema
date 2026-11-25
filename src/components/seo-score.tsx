import { seoScore, type SeoInput } from "@/lib/seo-score";

const LEVEL = {
  bom: { text: "Pronto para o Google", color: "#2f7d4f" },
  regular: { text: "Dá para melhorar", color: "#b7791f" },
  ruim: { text: "Fraco para o Google", color: "#b3261e" },
};

// Nota de SEO (0 a 100%) com a lista do que falta melhorar
export function SeoScore(props: SeoInput) {
  const { score, level, checks } = seoScore(props);
  const l = LEVEL[level];
  const todo = checks.filter((c) => !c.ok);
  return (
    <div className="space-y-3" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-display text-3xl" style={{ color: l.color }}>{score}%</span>
        <span className="text-xs" style={{ color: l.color }}>{l.text}</span>
      </div>
      <div className="h-1.5 bg-border" role="progressbar" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label="Nota de SEO">
        <div className="h-full" style={{ width: `${score}%`, background: l.color }} />
      </div>
      {todo.length ? (
        <ul className="space-y-2 text-xs">
          {todo.map((c) => <li key={c.label}><b>{c.label}:</b> {c.tip}</li>)}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Tudo preenchido como o Google gosta.</p>
      )}
      <p className="text-[11px] text-muted-foreground">A nota mede o preenchimento da página. Ela não garante posição no Google.</p>
    </div>
  );
}
