import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatarMoeda(valor: number) {
  return Number(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * Quantidade em pt-BR com ate 2 casas. Paletes saem fracionados (meio palete
 * existe), entao truncar em inteiro esconderia estoque real.
 */
export function formatarNumero(valor: number) {
  return Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

