import { defineConfig, loadEnv } from 'vite'

// Sem estas variáveis a app não arranca: falhar já no build em vez de em runtime.
function exigirVariaveis(nomes) {
  return {
    name: 'lvc-exigir-variaveis',
    apply: 'build',
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir, 'VITE_')
      const emFalta = nomes.filter((nome) => !env[nome])
      if (emFalta.length) {
        throw new Error(`Variáveis de ambiente em falta no build: ${emFalta.join(', ')}`)
      }
    },
  }
}

export default defineConfig({
  server: { port: 3000 },
  preview: { port: 4173 },
  build: { outDir: 'dist' },
  plugins: [
    exigirVariaveis(['VITE_SUPABASE_URL', 'VITE_SUPABASE_KEY']),
  ],
})
