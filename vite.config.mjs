import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'

// O main.js ainda é um script clássico (os handlers inline onclick precisam das
// suas funções globais), e o Vite não empacota nem copia scripts sem
// type="module". Este plugin copia-o tal como está para dist/main.js.
// Sai na tarefa 1.4, quando o main.js passar a módulo.
function copiarScriptClassico(ficheiro) {
  return {
    name: 'lvc-copiar-script-classico',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: ficheiro, source: readFileSync(ficheiro, 'utf8') })
    },
  }
}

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
    copiarScriptClassico('main.js'),
    exigirVariaveis(['VITE_SUPABASE_URL', 'VITE_SUPABASE_KEY']),
  ],
})
