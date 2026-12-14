import { describe, expect, it } from "vitest";
import type { Nota } from "@/types";
import { juntarNotas, repartir } from "./notasJuntas";

const nota = (id: string, extra: Partial<Nota> = {}): Nota => ({
  id,
  of_id: "of1",
  tenant_id: "t",
  tipo: "produto",
  numero: "392451",
  nf_palete: null,
  produto_id: "leite",
  quantidade_inicial: 510,
  valor_unitario: 60.72,
  observacao: null,
  user_id: null,
  created_at: "2026-12-11T10:00:00Z",
  ...extra,
});

describe("juntarNotas", () => {
  it("soma a NF dividida pelo palete e guarda a NF de palete", () => {
    const r = juntarNotas([nota("b"), nota("a", { quantidade_inicial: 1360, nf_palete: "392452" })]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ ids: ["b", "a"], quantidade_inicial: 1870, nf_palete: "392452" });
  });

  it("nao junta produto, OF, NF ou preco diferente", () => {
    const r = juntarNotas([
      nota("a"),
      nota("b", { produto_id: "creme" }),
      nota("c", { of_id: "of2" }),
      nota("d", { numero: "1" }),
      nota("e", { valor_unitario: 50 }),
    ]);
    expect(r.map((n) => n.ids)).toEqual([["a"], ["b"], ["c"], ["d"], ["e"]]);
  });

  it("nao junta linha sem NF nem nota de palete", () => {
    const palete = { tipo: "palete" as const, produto_id: null };
    expect(juntarNotas([nota("a", { numero: null }), nota("b", { numero: null })])).toHaveLength(2);
    expect(juntarNotas([nota("c", palete), nota("d", palete)])).toHaveLength(2);
  });
});

describe("repartir", () => {
  const partes = [{ notaId: "a", saldo: 1360 }, { notaId: "b", saldo: 510 }];

  it("carga inteira sai das duas linhas", () => {
    expect(repartir(partes, 1870)).toEqual([
      { nota_id: "a", quantidade: 1360 },
      { nota_id: "b", quantidade: 510 },
    ]);
  });

  it("usa uma linha so quando ela da conta", () => {
    expect(repartir(partes, 510)).toEqual([{ nota_id: "b", quantidade: 510 }]);
    expect(repartir(partes, 850)).toEqual([{ nota_id: "a", quantidade: 850 }]);
  });

  it("nunca tira mais que o saldo e sempre soma o pedido", () => {
    for (let q = 1; q <= 1870; q++) {
      const r = repartir(partes, q);
      expect(r.reduce((s, x) => s + x.quantidade, 0)).toBe(q);
      for (const x of r) expect(x.quantidade).toBeLessThanOrEqual(partes.find((p) => p.notaId === x.nota_id)!.saldo);
    }
  });
});
