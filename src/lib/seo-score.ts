// Nota de SEO dos cadastros (publicações, produtos, cursos): confere o preenchimento, não a posição no Google.
// Campo undefined = critério não se aplica àquele cadastro e fica fora da conta.

export type SeoInput = {
  title: string; // título que vai para o Google
  description: string; // descrição que vai para o Google
  slug?: string;
  text?: string; // texto corrido (sem marcação)
  minWords?: number; // tamanho mínimo do texto
  hasImage?: boolean;
  imageAlt?: string;
  headings?: number; // subtítulos no texto
  internalLinks?: number; // links para outras páginas do site
  hasCategory?: boolean;
};

export type SeoCheck = { label: string; ok: boolean; tip: string; weight: number };

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export function seoChecks(i: SeoInput): SeoCheck[] {
  const t = i.title.trim().length;
  const d = i.description.trim().length;
  const out: SeoCheck[] = [
    { label: "Título no Google", weight: 20, ok: t >= 30 && t <= 60,
      tip: t === 0 ? "Escreva o título." : t < 30 ? `Título curto (${t} letras). Use de 30 a 60, com o assunto principal no começo.` : `Título longo (${t} letras). O Google corta depois de 60.` },
    { label: "Descrição no Google", weight: 20, ok: d >= 110 && d <= 160,
      tip: d === 0 ? "Escreva a descrição: é o texto que aparece embaixo do título no Google." : d < 110 ? `Descrição curta (${d} letras). Use de 110 a 160 e diga o que a pessoa encontra na página.` : `Descrição longa (${d} letras). O Google corta depois de 160.` },
  ];
  if (i.slug !== undefined) {
    const n = i.slug.split("-").filter(Boolean).length;
    out.push({ label: "Endereço da página", weight: 5, ok: n >= 1 && n <= 7 && i.slug.length <= 70,
      tip: n === 0 ? "Defina o endereço da página." : "Endereço longo. Deixe só as palavras principais (até 7)." });
  }
  if (i.text !== undefined) {
    const min = i.minWords ?? 300;
    const n = words(i.text);
    out.push({ label: "Tamanho do texto", weight: 20, ok: n >= min, tip: `O texto tem ${n} palavras. Chegue a pelo menos ${min}.` });
  }
  if (i.hasImage !== undefined) out.push({ label: "Imagem", weight: 10, ok: i.hasImage, tip: "Coloque uma imagem: páginas com imagem aparecem melhor no Google e nas redes." });
  if (i.imageAlt !== undefined) out.push({ label: "Descrição da imagem", weight: 5, ok: i.imageAlt.trim().length >= 8, tip: "Descreva a imagem em uma frase (texto alternativo)." });
  if (i.headings !== undefined) out.push({ label: "Subtítulos", weight: 10, ok: i.headings >= 2, tip: `O texto tem ${i.headings} subtítulo(s). Use pelo menos 2 (linhas começando com ##).` });
  if (i.internalLinks !== undefined) out.push({ label: "Link para outra página do site", weight: 5, ok: i.internalLinks >= 1, tip: "Inclua um link para um curso, produto ou outra página da MON." });
  if (i.hasCategory !== undefined) out.push({ label: "Categoria", weight: 5, ok: i.hasCategory, tip: "Escolha uma categoria." });
  return out;
}

export function seoScore(i: SeoInput) {
  const checks = seoChecks(i);
  const total = checks.reduce((s, c) => s + c.weight, 0);
  const score = Math.round((checks.filter((c) => c.ok).reduce((s, c) => s + c.weight, 0) / total) * 100);
  const level = score >= 80 ? "bom" : score >= 50 ? "regular" : "ruim";
  return { score, level: level as "bom" | "regular" | "ruim", checks };
}
