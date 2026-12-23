// Entra uma vez por papel e guarda a sessão, que entrar() (helpers.mjs) reutiliza.
// Um papel sem credenciais no .env.test é saltado.
import { test as setup } from '@playwright/test'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { PAPEIS, entrarManual, ficheiroSessao } from './helpers.mjs'

// Início da corrida (correr.mjs): a 2.ª passagem usa as sessões da 1.ª.
const inicio = Number(process.env.LVC_INICIO || Infinity)

for (const papel of Object.keys(PAPEIS)) {
  setup(`guardar a sessão de ${papel}`, async ({ page }) => {
    const ficheiro = ficheiroSessao(papel)
    setup.skip(existsSync(ficheiro) && statSync(ficheiro).mtimeMs >= inicio, 'Sessão já guardada nesta corrida')
    mkdirSync(dirname(ficheiro), { recursive: true, mode: 0o700 })
    await entrarManual(page, papel)
    await page.context().storageState({ path: ficheiro })
  })
}
