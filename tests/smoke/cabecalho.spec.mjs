// O cabeçalho de cada ecrã não pode tapar conteúdo, nem partir o título em duas
// linhas, nem ter botões esticados, de 390 px (telemóvel) a 1920 px (desktop).
import { expect, test } from '@playwright/test'
import { SEED, abrirEquipa, abrirEvento, entrar, vigiarConsola } from './helpers.mjs'

// Larguras extra verificadas no projeto "desktop" (além da do próprio projeto).
const LARGURAS_DESKTOP = [768, 1024, 1920]

async function abrirDetalhe(page) {
  await abrirEquipa(page, SEED.equipa.nome)
  await abrirEvento(page, SEED.treinoPassado)
  await expect(page.locator('#eventDetailsScreen')).toBeVisible()
}

const ECRAS = [
  { id: 'dashboardScreen', abrir: async () => {} },
  { id: 'calendarScreen', abrir: (page) => abrirEquipa(page, SEED.equipa.nome) },
  { id: 'eventDetailsScreen', abrir: abrirDetalhe },
  {
    id: 'attendanceScreen',
    abrir: async (page) => {
      await abrirDetalhe(page)
      await page.getByRole('button', { name: '📋 Ver Presenças' }).click()
    },
  },
  { id: 'managementScreen', abrir: (page) => page.locator('#managementBtn').click() },
  { id: 'teamsManagementScreen', abrir: (page) => page.locator('#teamsMgmtBtn').click() },
  {
    // O botão "Gerenciar" do calendário está escondido (TODO em showCalendar).
    id: 'eventsManagementScreen',
    abrir: async (page) => {
      await abrirEquipa(page, SEED.equipa.nome)
      await page.evaluate(() => window.showEventManagement())
    },
  },
  {
    // Atletas (3.4): a partir do botão do calendário
    id: 'athletesScreen',
    abrir: async (page) => {
      await abrirEquipa(page, SEED.equipa.nome)
      await page.locator('#calendarAtletasBtn').click()
    },
  },
  {
    // Importar atletas por CSV: a partir do ecrã Equipas
    id: 'importAthletesScreen',
    abrir: async (page) => {
      await page.locator('#teamsMgmtBtn').click()
      await page.locator('#importarDeEquipasBtn').click()
    },
  },
  {
    // Séries de treinos (4.2): a partir do botão do calendário
    id: 'trainingSeriesScreen',
    abrir: async (page) => {
      await abrirEquipa(page, SEED.outraEquipa.nome)
      await page.locator('#calendarTreinosBtn').click()
    },
  },
  {
    // Pausas da época (4.2): a partir do ecrã Equipas
    id: 'seasonBreaksScreen',
    abrir: async (page) => {
      await page.locator('#teamsMgmtBtn').click()
      await page.locator('#pausasBtn').click()
    },
  },
  {
    id: 'attendanceReportScreen',
    abrir: (page) => page.locator('.action-btn', { hasText: 'Assiduidade' }).click(),
  },
]

/** Mede o ecrã visível e devolve a lista de problemas de layout encontrados. */
function problemasDeLayout(id) {
  const problemas = []
  const ecra = document.getElementById(id)
  const cabecalho = ecra.querySelector('.header')
  const descrever = (el) =>
    `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`

  window.scrollTo(0, 0)
  const cab = cabecalho.getBoundingClientRect()

  // 1. Nenhum elemento visível do conteúdo fica tapado pelo cabeçalho.
  for (const el of ecra.querySelectorAll('.content *')) {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    const estilo = getComputedStyle(el)
    if (estilo.visibility === 'hidden' || estilo.position === 'fixed') continue
    if (r.top < cab.bottom - 0.5) {
      problemas.push(`${descrever(el)} tapado: top ${Math.round(r.top)} < fundo do cabeçalho ${Math.round(cab.bottom)}`)
      if (problemas.length >= 5) break
    }
  }

  // 2. O título cabe numa linha e não é cortado.
  const titulo = cabecalho.querySelector('h1')
  const alturaLinha = parseFloat(getComputedStyle(titulo).lineHeight)
  if (titulo.getBoundingClientRect().height > alturaLinha * 1.5) {
    problemas.push(`título "${titulo.textContent}" em mais de uma linha`)
  }
  if (titulo.scrollWidth > titulo.clientWidth + 1) {
    problemas.push(`título "${titulo.textContent}" cortado`)
  }

  // 3. Nenhum botão do cabeçalho se estica por metade da largura ou mais.
  for (const botao of cabecalho.querySelectorAll('button')) {
    const r = botao.getBoundingClientRect()
    if (r.width > 0 && (r.left < 0 || r.right > window.innerWidth)) {
      problemas.push(`botão "${botao.textContent.trim()}" fora do ecrã (${Math.round(r.left)} a ${Math.round(r.right)} px)`)
    }
    if (r.width > 0 && r.width >= cab.width / 2) {
      problemas.push(`botão "${botao.textContent.trim()}" com ${Math.round(r.width)} px de ${Math.round(cab.width)} px`)
    }
  }

  // 4. Sem scroll horizontal.
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    problemas.push(`scroll horizontal: ${document.documentElement.scrollWidth} > ${window.innerWidth}`)
  }

  // 5. O cabeçalho fica no topo depois de fazer scroll.
  window.scrollTo(0, 400)
  const depois = cabecalho.getBoundingClientRect()
  if (Math.abs(depois.top) > 1 && window.scrollY > 0) {
    problemas.push(`cabeçalho não fica no topo com scroll (top ${Math.round(depois.top)})`)
  }
  window.scrollTo(0, 0)

  return problemas
}

test.describe('Cabeçalho', () => {
  for (const ecra of ECRAS) {
    test(`não tapa conteúdo em ${ecra.id}`, { tag: '@readonly' }, async ({ page }, testInfo) => {
      const erros = vigiarConsola(page)
      await entrar(page, 'admin')
      await ecra.abrir(page)

      const locEcra = page.locator(`#${ecra.id}`)
      await expect(locEcra).toBeVisible()
      if (!ecra.semEsperarCarregamento) {
        await expect(locEcra.locator('.loading', { hasText: 'Carregando' })).toHaveCount(0)
      }

      const larguras = [null]
      if (testInfo.project.name === 'desktop') larguras.push(...LARGURAS_DESKTOP)
      const alturaOriginal = page.viewportSize().height

      for (const largura of larguras) {
        if (largura) await page.setViewportSize({ width: largura, height: alturaOriginal })
        const larguraAtual = page.viewportSize().width
        const problemas = await page.evaluate(problemasDeLayout, ecra.id)
        expect(problemas, `${ecra.id} a ${larguraAtual} px`).toEqual([])
      }

      expect(erros).toEqual([])
    })
  }
})

// O ecrã de login não tem cabeçalho: o cartão tem de ficar centrado no fundo,
// dentro da janela e sem scroll horizontal.
function layoutDoLogin() {
  const cartao = document.querySelector('#loginScreen .login-card').getBoundingClientRect()
  return {
    // Com isMobile, o Chromium alarga a janela de layout quando o conteúdo
    // transborda: compara-se também com a largura do documento.
    janela: window.innerWidth,
    conteudo: document.documentElement.scrollWidth,
    esquerda: cartao.left,
    direita: window.innerWidth - cartao.right,
  }
}

test.describe('Ecrã de login', () => {
  test('cartão centrado e sem scroll horizontal', { tag: '@readonly' }, async ({ page }, testInfo) => {
    const erros = vigiarConsola(page)
    await page.goto('/')
    await expect(page.locator('#loginScreen .login-card')).toBeVisible()

    const larguras = [null]
    if (testInfo.project.name === 'desktop') larguras.push(...LARGURAS_DESKTOP)
    const alturaOriginal = page.viewportSize().height

    for (const largura of larguras) {
      if (largura) await page.setViewportSize({ width: largura, height: alturaOriginal })
      const larguraAtual = page.viewportSize().width
      const m = await page.evaluate(layoutDoLogin)
      const contexto = `login a ${larguraAtual} px: ${JSON.stringify(m)}`
      expect(m.janela, contexto).toBe(larguraAtual)
      expect(m.conteudo, contexto).toBeLessThanOrEqual(larguraAtual)
      expect(m.esquerda, contexto).toBeGreaterThanOrEqual(0)
      expect(m.direita, contexto).toBeGreaterThanOrEqual(0)
      expect(Math.abs(m.esquerda - m.direita), contexto).toBeLessThanOrEqual(1)
    }

    expect(erros).toEqual([])
  })
})
