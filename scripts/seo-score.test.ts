// node --test scripts/seo-score.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { seoScore } from "../src/lib/seo-score.ts";

const bom = {
  title: "Baunilha na perfumaria: da fava à fórmula", // 41
  description: "Conheça a origem da baunilha, a diferença entre vanilina e fava natural e como usar a nota em fórmulas gourmand e ambaradas.",
  slug: "baunilha-da-fava-a-formula", text: Array(320).fill("palavra").join(" "), hasImage: true, imageAlt: "Flor e favas de baunilha",
  headings: 2, internalLinks: 1, hasCategory: true,
};

test("cadastro completo = 100%", () => {
  const r = seoScore(bom);
  assert.equal(r.score, 100);
  assert.equal(r.level, "bom");
});

test("vazio = 0% e lista o que falta", () => {
  const r = seoScore({ ...bom, title: "", description: "", slug: "", text: "", hasImage: false, imageAlt: "", headings: 0, internalLinks: 0, hasCategory: false });
  assert.equal(r.score, 0);
  assert.equal(r.level, "ruim");
  assert.ok(r.checks.every((c) => !c.ok && c.tip));
});

test("critério ausente fica fora da conta (produto sem subtítulos)", () => {
  const r = seoScore({ title: bom.title, description: bom.description, hasImage: false });
  assert.equal(r.checks.length, 3);
  assert.equal(r.score, 80); // 40 de 50
});

test("título e descrição longos reprovam", () => {
  const r = seoScore({ ...bom, title: "x".repeat(61), description: "y".repeat(161) });
  assert.equal(r.score, 60);
  assert.equal(r.level, "regular");
});
