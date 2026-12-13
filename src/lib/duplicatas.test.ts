import { describe, expect, it } from "vitest";
import { acharDuplicata, duplicataNaEntrada, normalizarNf, variantesNf, type NotaLancada, type NotaNova } from "./duplicatas";

const lancadas: NotaLancada[] = [
  { numero: "391819", tipo: "produto", ofNumero: "6100277094", createdAt: "2026-12-08T14:00:00Z" },
  { numero: "391820", tipo: "palete", ofNumero: "6100277094", createdAt: "2026-12-08T14:00:00Z" },
  { numero: null, tipo: "palete", ofNumero: "6100256090", createdAt: "2026-10-08T14:00:00Z" },
  { numero: "378931", tipo: "produto", ofNumero: "6100256090", createdAt: "2026-10-08T14:00:00Z" },
  { numero: "500001", tipo: "produto", ofNumero: "6100999999", createdAt: "2026-10-09T01:30:00Z" },
];
const prod = (numero: string | null): NotaNova => ({ tipo: "produto", numero });
const pal = (numero: string | null): NotaNova => ({ tipo: "palete", numero });

describe("normalizarNf", () => {
  it("trata o numero impresso na DANFE como o digitado", () => {
    expect(normalizarNf("000.392.058")).toBe("392058");
    expect(normalizarNf(" 392058 ")).toBe("392058");
    expect(normalizarNf("00000")).toBe("0");
    expect(normalizarNf("385690*")).toBe("385690*");
    expect(normalizarNf(null)).toBe("");
    expect(variantesNf("000.392.058")).toEqual(["000.392.058", "392058"]);
  });
});

describe("duplicataNaEntrada", () => {
  it("deixa passar OF e NF novas", () => {
    expect(duplicataNaEntrada("6100300000", [prod("400001"), pal("400002")], lancadas)).toBeNull();
  });
  it("barra OF ja lancada (caso real 6100269285) e diz quando", () => {
    expect(duplicataNaEntrada("6100277094", [prod("400001")], lancadas)).toMatch(/OF 6100277094 já foi lançada em 08\/12\/2026/);
  });
  it("barra NF de produto e de palete ja lancadas em outra OF", () => {
    expect(duplicataNaEntrada("6100300000", [prod("391819")], lancadas)).toMatch(/NF de produto 391819.*OF 6100277094/);
    expect(duplicataNaEntrada("6100300000", [prod("400001"), pal("391820")], lancadas)).toMatch(/NF de palete 391820.*OF 6100277094/);
  });
  it("pega a duplicata mesmo com pontos e zeros da DANFE", () => {
    expect(duplicataNaEntrada("6100300000", [prod("000.391.819")], lancadas)).toMatch(/391819 já foi lançada/);
  });
  it("aceita a mesma NF em varias linhas do mesmo lancamento (16 + 6)", () => {
    expect(duplicataNaEntrada("6100300000", [prod("400001"), prod("400001"), pal("400002")], lancadas)).toBeNull();
  });
  it("aceita so a nota de palete numa OF que ja tem produto", () => {
    expect(duplicataNaEntrada("6100999999", [pal("500002")], lancadas)).toBeNull();
    expect(duplicataNaEntrada("6100999999", [pal(null)], lancadas)).toBeNull();
  });
  it("nao repete palete sem nota na mesma OF", () => {
    expect(duplicataNaEntrada("6100256090", [pal(null)], lancadas)).toMatch(/sem nota/);
  });
  it("barra a mesma NF como produto e palete", () => {
    expect(duplicataNaEntrada("6100300000", [prod("400001"), pal("400001")], lancadas)).toMatch(/produto e como palete/);
  });
  it("NF de palete zerada orienta a marcar 'sem nota'", () => {
    expect(duplicataNaEntrada("6100300000", [prod("400001"), pal("000")], lancadas)).toMatch(/Chegou sem nota/);
  });
  it("produto sem NF nao e duplicata", () => {
    expect(duplicataNaEntrada("6100300000", [prod(null), prod("")], lancadas)).toBeNull();
  });
  it("mostra a data no horario do Brasil", () => {
    expect(duplicataNaEntrada("6100300000", [prod("500001")], lancadas)).toMatch(/08\/10\/2026/);
  });
});

describe("acharDuplicata", () => {
  it("diz em qual campo esta o problema", () => {
    expect(acharDuplicata("6100277094", [prod("400001")], lancadas)).toMatchObject({ campo: "of" });
    expect(acharDuplicata("6100300000", [prod("000.391.819")], lancadas)).toMatchObject({ campo: "produto", nf: "391819" });
    expect(acharDuplicata("6100300000", [prod("400001"), pal("391820")], lancadas)).toMatchObject({ campo: "palete", nf: "391820" });
    expect(acharDuplicata("6100300000", [prod("400001"), pal("0")], lancadas)).toMatchObject({ campo: "palete" });
    expect(acharDuplicata("6100300000", [prod("400001")], lancadas)).toBeNull();
  });
});
