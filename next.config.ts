import type { NextConfig } from "next";

/**
 * Cabecalhos de seguranca em todas as paginas.
 * - frame-ancestors / X-Frame-Options: ninguem abre o sistema dentro de outra
 *   pagina para roubar clique ou senha.
 * - base-uri, object-src, form-action: fecham caminhos comuns de injecao.
 * - camera liberada so para o proprio site (leitura do codigo de barras da NF).
 * Nao ha script-src: exigiria nonce por requisicao e deixaria toda pagina
 * dinamica. HSTS ja vem da Vercel.
 */
const cabecalhos = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers() {
    return [{ source: "/:path*", headers: cabecalhos }];
  },
};

export default nextConfig;
