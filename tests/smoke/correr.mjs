// npm run test:smoke: corre os testes de fumo em duas passagens, primeiro os
// @readonly em paralelo e depois os que escrevem, um de cada vez (ver
// playwright.config.mjs). São duas execuções, e não projetos dependentes, para
// que pedir um só ficheiro não corra todos os @readonly, e para que uma falha
// na leitura não salte os testes que escrevem.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const cli = createRequire(import.meta.url).resolve('@playwright/test/cli')
const inicio = String(Date.now())
let codigo = 0

for (const passagem of ['leitura', 'escrita']) {
  console.log(`\n=== Testes de fumo: ${passagem} ===`)
  const r = spawnSync(process.execPath, [cli, 'test', '--pass-with-no-tests', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, LVC_PASSAGEM: passagem, LVC_INICIO: inicio },
  })
  if (r.error) throw r.error
  if (r.signal || r.status === 130) process.exit(130) // interrompido (Ctrl+C)
  codigo ||= r.status
}

process.exit(codigo)
