// Importado pelos testes ANTES de ./index.ts: impede o Deno.serve de arrancar.
(globalThis as { __LVC_MODO_TESTE__?: boolean }).__LVC_MODO_TESTE__ = true;
