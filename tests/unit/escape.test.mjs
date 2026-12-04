// @vitest-environment jsdom
// Testes de escapeHtml e jsArg (src/ui/escape.js).
import { describe, expect, it } from 'vitest'
import { escapeHtml, jsArg } from '../../src/ui/escape.js'

const XSS = '<img src=x onerror=alert(1)>'

describe('escapeHtml', () => {
  it.each([
    ['&', '&amp;'],
    ['<', '&lt;'],
    ['>', '&gt;'],
    ['"', '&quot;'],
    ["'", '&#39;'],
  ])('escapa %s', (entrada, saida) => {
    expect(escapeHtml(entrada)).toBe(saida)
  })

  it('neutraliza uma tag com handler', () => {
    expect(escapeHtml(XSS)).toBe('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('null e undefined dão string vazia', () => {
    expect(escapeHtml(null)).toBe('')
    expect(escapeHtml(undefined)).toBe('')
  })

  it('converte números e booleanos', () => {
    expect(escapeHtml(0)).toBe('0')
    expect(escapeHtml(12)).toBe('12')
    expect(escapeHtml(false)).toBe('false')
  })

  it('não mexe em texto sem caracteres especiais (incluindo acentos)', () => {
    expect(escapeHtml('Lousã Voleibol — Sub-16')).toBe('Lousã Voleibol — Sub-16')
  })

  it('não é idempotente: aplicar duas vezes escapa o & outra vez', () => {
    // Documenta a regra: escapar uma única vez, só na interpolação.
    expect(escapeHtml(escapeHtml('a & b'))).toBe('a &amp;amp; b')
  })

  it('no DOM, o texto escapado aparece tal e qual e não cria elementos', () => {
    const div = document.createElement('div')
    div.innerHTML = `<span>${escapeHtml(XSS)}</span>`
    expect(div.querySelector('img')).toBeNull()
    expect(div.textContent).toBe(XSS)
  })

  it('no DOM, o valor de um atributo não sai das aspas', () => {
    const valor = `x" onmouseover="alert(1)' data-x='`
    const div = document.createElement('div')
    div.innerHTML = `<input value="${escapeHtml(valor)}">`
    const input = div.querySelector('input')
    expect(input.getAttribute('onmouseover')).toBeNull()
    expect(input.getAttribute('value')).toBe(valor)
  })
})

describe('jsArg', () => {
  // Põe a chamada num onclick via innerHTML, lê o atributo como o browser
  // (descodificado) e corre-o; devolve os argumentos recebidos.
  function argumentosRecebidos(...valores) {
    const div = document.createElement('div')
    div.innerHTML = `<button onclick="fn(${valores.map(jsArg).join(', ')})"></button>`
    const botao = div.querySelector('button')
    expect(div.querySelectorAll('*')).toHaveLength(1)
    const codigo = botao.getAttribute('onclick')
    let recebidos
    new Function('fn', codigo)((...args) => { recebidos = args })
    return recebidos
  }

  it.each([
    ['uuid', 'e2e00000-0000-4000-8000-000000000001'],
    ['aspa simples', "o'neil@LVC.local"],
    ['aspas duplas', 'a"b'],
    ['tentativa de fechar a string', "x'); alert(1); ('"],
    ['tentativa de fechar o atributo', 'x" onmouseover="alert(1)'],
    ['tag e </script>', `${XSS}</script>`],
    ['barra invertida e quebras de linha', 'a\\b\nc d'],
    ['entidade já escrita', '&amp; &#39;'],
  ])('%s chega à função sem alterações', (_nome, valor) => {
    expect(argumentosRecebidos(valor)).toEqual([valor])
  })

  it('vários argumentos e tipos', () => {
    expect(argumentosRecebidos('a', 7, null)).toEqual(['a', 7, null])
  })

  it('undefined passa a null (JSON.stringify não o representa)', () => {
    expect(argumentosRecebidos(undefined)).toEqual([null])
  })

  it('o resultado não tem aspas por escapar', () => {
    expect(jsArg("a'b\"c")).toBe('&quot;a&#39;b\\&quot;c&quot;')
  })
})
