// @vitest-environment jsdom
// Lista compacta (src/ui/lista.js): pesquisa, contagem, HTML das linhas e menus.
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  LIMIAR_PESQUISA, acoesHtml, aplicarPesquisas, corresponde, instalarListas, linhaLista, listaHtml,
  normalizar, precisaPesquisa, rotuloContagem,
} from '../../src/ui/lista.js'

const XSS = '<img src=x onerror=alert(1)>'

describe('normalizar e corresponde', () => {
  it('ignora acentos, maiúsculas e espaços a mais', () => {
    expect(normalizar('  Iniciados  João ')).toBe('iniciados joao')
    expect(normalizar(null)).toBe('')
  })

  it('exige todas as palavras, por qualquer ordem', () => {
    const texto = normalizar('Minis A · Ana Simões, Rui Costa')
    expect(corresponde(texto, 'simoes')).toBe(true)
    expect(corresponde(texto, 'RUI minis')).toBe(true)
    expect(corresponde(texto, 'rui juvenis')).toBe(false)
    expect(corresponde(texto, '   ')).toBe(true)
  })
})

describe('rotuloContagem e precisaPesquisa', () => {
  it('sem filtro dá o total com o nome; com filtro, "x de y"', () => {
    expect(rotuloContagem(14, 14, ['equipa', 'equipas'])).toBe('14 equipas')
    expect(rotuloContagem(1, 1, ['equipa', 'equipas'])).toBe('1 equipa')
    expect(rotuloContagem(4, 14, ['equipa', 'equipas'])).toBe('4 de 14')
  })

  it('a pesquisa aparece só acima do limiar', () => {
    expect(LIMIAR_PESQUISA).toBe(10)
    expect(precisaPesquisa(10)).toBe(false)
    expect(precisaPesquisa(11)).toBe(true)
  })
})

describe('acoesHtml', () => {
  it('sem ações: contentor vazio', () => {
    expect(acoesHtml('X', [])).toBe('<div class="item-acoes"></div>')
  })

  it('uma ação: botão na linha, com aria-label opcional', () => {
    const html = acoesHtml('Minis A', [{ rotulo: 'Editar', ariaLabel: 'Editar proposta Minis A', onclick: 'f()' }])
    expect(html).toContain('class="btn-linha"')
    expect(html).toContain('aria-label="Editar proposta Minis A"')
    expect(html).not.toContain('menu-acoes')
  })

  it('duas ou mais: menu "⋯" com o título e as destrutivas marcadas', () => {
    const html = acoesHtml(XSS, [
      { rotulo: 'Editar', onclick: 'a()' },
      { rotulo: 'Arquivar', onclick: 'b()', perigo: true },
    ])
    expect(html).toContain('<details class="menu-acoes">')
    expect(html).toContain('class="menu-acoes-item perigo"')
    expect(html).not.toContain(XSS)
    expect(html).toContain('Ações de &lt;img')
  })
})

describe('linhaLista', () => {
  it('escapa o texto e junta o texto de pesquisa normalizado', () => {
    const html = linhaLista({
      titulo: XSS,
      etiquetas: [{ texto: 'Pendente', classe: 'estado-pendente' }],
      meta: ['Iniciados', { texto: 'Ana Simões', classe: 'x' }],
      pesquisa: 'Descrição',
      atributos: { 'data-team-id': '"id"' },
    })
    expect(html).not.toContain(XSS)
    expect(html).toContain('data-team-id="&quot;id&quot;"')
    expect(html).toContain('data-pesquisa="&lt;img src=x onerror=alert(1)&gt; iniciados ana simoes pendente descricao"')
    expect(html).toContain('<div class="item-principal">')
  })

  it('com "abrir", a área principal é um botão com seta', () => {
    const html = linhaLista({ titulo: 'Juvenis', abrir: 'showCalendar(&quot;1&quot;)' })
    expect(html).toContain('<button type="button" class="item-principal item-abrir" onclick="showCalendar(&quot;1&quot;)">')
    expect(html).toContain('class="item-seta"')
  })

  it('partes vazias da meta ficam marcadas (escondidas no telemóvel)', () => {
    const html = linhaLista({ titulo: 'X', meta: ['', { html: '<b>ok</b>' }] })
    expect(html).toContain('class="item-meta-parte vazia"')
    expect(html).toContain('<b>ok</b>')
  })

  it('nota opcional, com classe', () => {
    expect(linhaLista({ titulo: 'X', nota: 'Recusada: <motivo>', notaClasse: 'proposta-recusa' }))
      .toContain('<span class="item-nota proposta-recusa">Recusada: &lt;motivo&gt;</span>')
    expect(linhaLista({ titulo: 'X' })).not.toContain('item-nota')
  })
})

describe('listaHtml, pesquisa e menus (DOM)', () => {
  const linhas = (n) => Array.from({ length: n }, (_, i) =>
    linhaLista({ titulo: i === 0 ? 'Seniores F' : `Equipa ${i}`, meta: [i === 0 ? 'Joana Simões' : 'Rui'] }))

  beforeAll(() => instalarListas())
  afterEach(() => { document.body.innerHTML = '' })

  it('sem pesquisa até 10 itens', () => {
    document.body.innerHTML = listaHtml({ id: 'l1', linhas: linhas(10), nomes: ['equipa', 'equipas'] })
    expect(document.querySelector('.lista-pesquisa')).toBeNull()
    expect(document.querySelectorAll('#l1 > .item-lista')).toHaveLength(10)
  })

  it('com 11 itens filtra, conta e mantém o termo ao voltar a renderizar', () => {
    const render = () => {
      document.body.innerHTML = listaHtml({ id: 'l2', linhas: linhas(11), nomes: ['equipa', 'equipas'] })
      aplicarPesquisas(document)
    }
    render()
    const input = () => document.querySelector('.lista-pesquisa input')
    expect(document.querySelector('.lista-contagem').textContent).toBe('11 equipas')

    input().value = 'simoes'
    input().dispatchEvent(new Event('input', { bubbles: true }))
    const visiveis = () => [...document.querySelectorAll('#l2 > .item-lista')].filter(li => !li.hidden)
    expect(visiveis()).toHaveLength(1)
    expect(document.querySelector('.lista-contagem').textContent).toBe('1 de 11')
    expect(document.querySelector('.lista-sem-resultados').hidden).toBe(true)

    render()
    expect(input().value).toBe('simoes')
    expect(visiveis()).toHaveLength(1)

    input().value = 'nada disto'
    input().dispatchEvent(new Event('input', { bubbles: true }))
    expect(visiveis()).toHaveLength(0)
    expect(document.querySelector('.lista-sem-resultados').hidden).toBe(false)
  })

  it('um menu aberto de cada vez; fecha ao escolher, com Esc e com clique fora', () => {
    const acoes = [{ rotulo: 'A', onclick: '' }, { rotulo: 'B', onclick: '' }]
    document.body.innerHTML = listaHtml({
      id: 'l3',
      linhas: [linhaLista({ titulo: 'Um', acoes }), linhaLista({ titulo: 'Dois', acoes })],
      nomes: ['x', 'x'],
    }) + '<p id="fora">fora</p>'
    const [m1, m2] = document.querySelectorAll('details.menu-acoes')

    m1.open = true
    m1.dispatchEvent(new Event('toggle'))
    m2.open = true
    m2.dispatchEvent(new Event('toggle'))
    expect(m1.open).toBe(false)

    m2.querySelector('.menu-acoes-item').click()
    expect(m2.open).toBe(false)

    m1.open = true
    m1.querySelector('.menu-acoes-fechar').click()
    expect(m1.open).toBe(false)

    m1.open = true
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(m1.open).toBe(false)

    m1.open = true
    document.getElementById('fora').click()
    expect(m1.open).toBe(false)
  })
})
