import { describe, expect, it } from "vitest";
import { montarEntrada, temNotaPalete, type ItemEntrada, type PaleteEntrada } from "./entrada";

const semPalete: PaleteEntrada = { nf: "", chep: "", fisico: "", fisicoEditado: false, tipo: "PBR", semNota: false };
const leite = (over: Partial<ItemEntrada> = {}): ItemEntrada => ({
  produto_id: "p1", numero: "391819", quantidade: "1870", valor: "51.6", ...over,
});
const vazio: ItemEntrada = { produto_id: "", numero: "", quantidade: "", valor: "" };

function notas(r: ReturnType<typeof montarEntrada>) {
  if ("erro" in r) throw new Error(`esperava notas, veio erro: ${r.erro}`);
  return r.notas;
}
function erro(r: ReturnType<typeof montarEntrada>) {
  if (!("erro" in r)) throw new Error("esperava erro");
  return r.erro;
}

describe("montarEntrada", () => {
  it("exige o numero da OF", () => {
    expect(erro(montarEntrada(" ", [leite()], semPalete, false))).toMatch(/OF/);
  });

  it("so mercadoria: uma nota de produto em caixas, sem nota de palete", () => {
    const n = notas(montarEntrada("6100277094", [leite()], semPalete, false));
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ tipo: "produto", quantidade_inicial: 1870, valor_unitario: 51.6, nf_palete: null });
  });

  it("sugestao do fisico sozinha (nao digitada) nao cria nota de palete nem da erro", () => {
    const n = notas(montarEntrada("1", [leite()], { ...semPalete, fisico: "22", fisicoEditado: false }, false));
    expect(n.map((x) => x.tipo)).toEqual(["produto"]);
  });

  it("fisico digitado sem nenhuma nota de palete: avisa em vez de descartar", () => {
    expect(erro(montarEntrada("1", [leite()], { ...semPalete, fisico: "22", fisicoEditado: true }, false))).toMatch(
      /sem NF de palete/
    );
  });

  it("16 CHEP na nota / 22 PBR no fisico: saldo e o CHEP, fisico so anotado", () => {
    const n = notas(
      montarEntrada("1", [leite()], { nf: "391820", chep: "16", fisico: "22", fisicoEditado: false, tipo: "PBR", semNota: false }, false)
    );
    expect(n[0].nf_palete).toBe("391820");
    expect(n[1]).toMatchObject({
      tipo: "palete", numero: "391820", quantidade_inicial: 16, fisico_quantidade: 22, fisico_tipo: "PBR", produto_id: null,
    });
  });

  it("22 CHEP na nota / 22 CHEP no fisico", () => {
    const n = notas(
      montarEntrada("1", [leite()], { nf: "9", chep: "22", fisico: "22", fisicoEditado: false, tipo: "CHEP", semNota: false }, false)
    );
    expect(n[1]).toMatchObject({ quantidade_inicial: 22, fisico_quantidade: 22, fisico_tipo: "CHEP" });
  });

  it("NF de palete com zero CHEP e aceita", () => {
    const n = notas(
      montarEntrada("1", [leite()], { nf: "9", chep: "0", fisico: "22", fisicoEditado: false, tipo: "PBR", semNota: false }, false)
    );
    expect(n[1]).toMatchObject({ numero: "9", quantidade_inicial: 0 });
  });

  it("so paletes: a linha de produto em branco nao conta", () => {
    const n = notas(
      montarEntrada("1", [vazio], { nf: "9", chep: "16", fisico: "", fisicoEditado: false, tipo: "PBR", semNota: false }, false)
    );
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ tipo: "palete", quantidade_inicial: 16, fisico_quantidade: null, fisico_tipo: null });
  });

  it("chegou so PBR sem nota de palete: registra o fisico com 0 CHEP e sem NF", () => {
    const p: PaleteEntrada = { nf: "123", chep: "16", fisico: "22", fisicoEditado: false, tipo: "PBR", semNota: true };
    const n = notas(montarEntrada("1", [leite()], p, false));
    expect(n[0].nf_palete).toBeNull();
    expect(n[1]).toMatchObject({ tipo: "palete", numero: null, quantidade_inicial: 0, fisico_quantidade: 22, fisico_tipo: "PBR" });
  });

  it("sem nota de palete exige a quantidade fisica", () => {
    const p: PaleteEntrada = { ...semPalete, semNota: true };
    expect(erro(montarEntrada("1", [leite()], p, false))).toMatch(/físico/);
  });

  it("com nota de palete exige NF e o CHEP da nota", () => {
    expect(erro(montarEntrada("1", [leite()], { ...semPalete, chep: "16" }, false))).toMatch(/NF de palete/);
    expect(erro(montarEntrada("1", [leite()], { ...semPalete, nf: "9" }, false))).toMatch(/CHEP/);
    expect(erro(montarEntrada("1", [leite()], { ...semPalete, nf: "9", chep: "1.5" }, false))).toMatch(/CHEP/);
  });

  it("varios produtos com a mesma NF de palete", () => {
    const n = notas(
      montarEntrada(
        "1",
        [leite({ quantidade: "1445" }), leite({ produto_id: "p2", quantidade: "425" })],
        { nf: "9", chep: "16", fisico: "22", fisicoEditado: false, tipo: "PBR", semNota: false },
        false
      )
    );
    expect(n.map((x) => [x.tipo, x.quantidade_inicial])).toEqual([
      ["produto", 1445], ["produto", 425], ["palete", 16],
    ]);
    expect(n.slice(0, 2).every((x) => x.nf_palete === "9")).toBe(true);
  });

  it("produto exige caixas inteiras, valor e produto escolhido", () => {
    expect(erro(montarEntrada("1", [leite({ quantidade: "0" })], semPalete, false))).toMatch(/caixas/);
    expect(erro(montarEntrada("1", [leite({ quantidade: "10.5" })], semPalete, false))).toMatch(/caixas/);
    expect(erro(montarEntrada("1", [leite({ valor: "" })], semPalete, false))).toMatch(/valor/);
    expect(erro(montarEntrada("1", [leite({ produto_id: "" })], semPalete, false))).toMatch(/produto/);
  });

  it("NF obrigatoria ligada exige a NF do produto; desligada nao exige", () => {
    expect(erro(montarEntrada("1", [leite({ numero: "" })], semPalete, true))).toMatch(/NF obrigatória/);
    expect(notas(montarEntrada("1", [leite({ numero: "" })], semPalete, false))).toHaveLength(1);
  });

  it("fisico com letras e recusado", () => {
    const p: PaleteEntrada = { nf: "9", chep: "16", fisico: "2x", fisicoEditado: true, tipo: "PBR", semNota: false };
    expect(erro(montarEntrada("1", [leite()], p, false))).toMatch(/inteiro/);
  });

  it("entrada vazia e recusada", () => {
    expect(erro(montarEntrada("1", [vazio], semPalete, false))).toMatch(/produto/);
  });
});

describe("temNotaPalete", () => {
  it("liga com NF, com CHEP ou com 'sem nota'; nao liga so com o fisico", () => {
    expect(temNotaPalete({ nf: "9", chep: "", fisico: "", fisicoEditado: false, tipo: "PBR", semNota: false })).toBe(true);
    expect(temNotaPalete({ nf: "", chep: "0", fisico: "", fisicoEditado: false, tipo: "PBR", semNota: false })).toBe(true);
    expect(temNotaPalete({ nf: "", chep: "", fisico: "", fisicoEditado: false, tipo: "PBR", semNota: true })).toBe(true);
    expect(temNotaPalete({ nf: "", chep: "", fisico: "22", fisicoEditado: true, tipo: "PBR", semNota: false })).toBe(false);
  });
});
