// Lista compacta (padrão das listas de itens; ver "Convenções" no CLAUDE.md).
//
// Uma linha por item: nome e etiquetas na 1.ª linha, informação essencial na
// 2.ª (separada por " · "). Abaixo de 768 px a 2.ª linha corta com "…"; a
// partir daí a linha passa a colunas (definidas por lista em --colunas).
// Ações: uma só fica como botão na linha; duas ou mais vão para o menu "⋯"
// (painel no fundo do ecrã abaixo de 600 px, menu suspenso acima). Com mais de
// LIMIAR_PESQUISA itens aparece uma caixa de pesquisa, que filtra no browser.
//
// As funções que geram HTML devolvem texto para innerHTML e escapam elas
// próprias o texto que recebem; os onclick chegam já montados com jsArg.

import { escapeHtml } from './escape.js'

/** A partir de quantos itens (exclusive) a lista tem caixa de pesquisa. */
export const LIMIAR_PESQUISA = 10

/** Texto para comparar: minúsculas, sem acentos e com os espaços normalizados. */
export function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** O texto (já normalizado) contém todas as palavras do termo, por qualquer ordem? */
export function corresponde(textoNormalizado, termo) {
  const palavras = normalizar(termo).split(' ').filter(Boolean)
  return palavras.every(p => textoNormalizado.includes(p))
}

/**
 * Contador da pesquisa: "14 equipas" sem filtro, "4 de 14" com filtro.
 * nomes: [singular, plural].
 */
export function rotuloContagem(visiveis, total, [singular, plural]) {
  if (visiveis === total) return `${total} ${total === 1 ? singular : plural}`
  return `${visiveis} de ${total}`
}

/** Mostra a caixa de pesquisa? */
export function precisaPesquisa(total) {
  return total > LIMIAR_PESQUISA
}

const atributosHtml = (atributos = {}) =>
  Object.entries(atributos)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`)
    .join('')

/**
 * Etiqueta (chip) de estado: { texto, classe }.
 * As cores vêm das classes (ex.: estado-ativa, estado-pendente).
 */
function etiquetaHtml({ texto, classe = '' }) {
  return `<span class="etiqueta ${escapeHtml(classe)}">${escapeHtml(texto)}</span>`
}

/** Parte da 2.ª linha: texto simples, ou { texto, classe }, ou { html, classe } (já escapado). */
function parteMetaHtml(parte) {
  const p = typeof parte === 'string' || parte == null ? { texto: parte ?? '' } : parte
  const conteudo = p.html ?? escapeHtml(p.texto ?? '')
  const vazia = conteudo === '' ? ' vazia' : ''
  return `<span class="item-meta-parte${vazia}${p.classe ? ` ${escapeHtml(p.classe)}` : ''}">${conteudo}</span>`
}

/**
 * Botão de ação: { rotulo, onclick, perigo, ariaLabel }.
 * onclick é código JS já montado (com jsArg nos argumentos).
 */
function botaoAcaoHtml(acao, classeBase) {
  const classes = [classeBase, acao.perigo ? 'perigo' : ''].filter(Boolean).join(' ')
  const aria = acao.ariaLabel ? ` aria-label="${escapeHtml(acao.ariaLabel)}"` : ''
  return `<button type="button" class="${classes}"${aria} onclick="${acao.onclick}">${escapeHtml(acao.rotulo)}</button>`
}

/** As ações de uma linha: nada, um botão, ou o menu "⋯" com duas ou mais. */
export function acoesHtml(titulo, acoes = []) {
  if (acoes.length === 0) return '<div class="item-acoes"></div>'
  if (acoes.length === 1) {
    return `<div class="item-acoes">${botaoAcaoHtml(acoes[0], 'btn-linha')}</div>`
  }
  return `
    <div class="item-acoes">
      <details class="menu-acoes">
        <summary aria-label="Ações de ${escapeHtml(titulo)}" title="Ações">⋯</summary>
        <div class="menu-acoes-lista">
          <div class="menu-acoes-titulo">${escapeHtml(titulo)}</div>
          ${acoes.map(a => botaoAcaoHtml(a, 'menu-acoes-item')).join('')}
          <button type="button" class="menu-acoes-fechar">Cancelar</button>
        </div>
      </details>
    </div>`
}

/**
 * Uma linha da lista.
 * - titulo: nome do item (1.ª linha).
 * - etiquetas: [{ texto, classe }] (chips de estado).
 * - meta: partes da 2.ª linha (ver parteMetaHtml); numa lista, todas as linhas
 *   têm o mesmo número de partes, para as colunas alinharem no desktop.
 * - nota: texto opcional numa 3.ª linha (até 2 linhas), com notaClasse.
 * - abrir: código JS da ação principal; a área do nome passa a botão, com "›".
 * - acoes: ver acoesHtml.
 * - pesquisa: texto extra para a pesquisa (o título e a meta já entram).
 * - classe, atributos: na <li> (ex.: { 'data-team-id': id }).
 */
export function linhaLista({
  titulo, etiquetas = [], meta = [], nota, notaClasse = '', abrir, acoes = [],
  pesquisa = '', classe = '', atributos = {},
}) {
  const textoMeta = meta.map(p => (typeof p === 'string' ? p : p?.texto ?? '')).join(' ')
  const textoPesquisa = normalizar(`${titulo} ${textoMeta} ${etiquetas.map(e => e.texto).join(' ')} ${pesquisa}`)
  const corpo = `
      <span class="item-linha1">
        <span class="item-titulo">${escapeHtml(titulo)}</span>
        <span class="item-etiquetas">${etiquetas.map(etiquetaHtml).join('')}</span>
      </span>
      <span class="item-meta">${meta.map(parteMetaHtml).join('')}</span>
      ${nota ? `<span class="item-nota ${escapeHtml(notaClasse)}">${escapeHtml(nota)}</span>` : ''}`
  const principal = abrir
    ? `<button type="button" class="item-principal item-abrir" onclick="${abrir}">${corpo}<span class="item-seta" aria-hidden="true">›</span></button>`
    : `<div class="item-principal">${corpo}</div>`
  return `
    <li class="item-lista${classe ? ` ${escapeHtml(classe)}` : ''}" data-pesquisa="${escapeHtml(textoPesquisa)}"${atributosHtml(atributos)}>
      ${principal}
      ${acoesHtml(titulo, acoes)}
    </li>`
}

/**
 * Lista completa: caixa de pesquisa (se houver mais de LIMIAR_PESQUISA itens)
 * e a <ul>. id identifica a lista (o termo pesquisado mantém-se entre
 * renderizações); colunas é o grid-template-columns da área principal no
 * desktop (título, partes da meta e etiquetas, por esta ordem).
 * Depois de pôr o HTML na página, chamar aplicarPesquisas(container).
 */
export function listaHtml({ id, linhas, nomes, colunas, rotuloPesquisa = 'Pesquisar' }) {
  const total = linhas.length
  const caixa = precisaPesquisa(total)
    ? `
    <div class="lista-pesquisa" data-lista="${escapeHtml(id)}" data-nomes="${escapeHtml(nomes.join('|'))}">
      <input type="search" placeholder="🔍 ${escapeHtml(rotuloPesquisa)}…" aria-label="${escapeHtml(rotuloPesquisa)}"
        autocomplete="off" spellcheck="false" value="${escapeHtml(termos.get(id) ?? '')}">
      <span class="lista-contagem" aria-live="polite">${escapeHtml(rotuloContagem(total, total, nomes))}</span>
    </div>
    <p class="lista-sem-resultados" data-lista="${escapeHtml(id)}" hidden>Nenhum resultado.</p>`
    : ''
  const estilo = colunas ? ` style="--colunas: ${escapeHtml(colunas)}"` : ''
  return `${caixa}<ul class="lista-compacta" id="${escapeHtml(id)}"${estilo}>${linhas.join('')}</ul>`
}

// Termo pesquisado por lista (id -> texto), para sobreviver a renderizações.
const termos = new Map()

/** Aplica o termo de uma caixa de pesquisa à sua lista e atualiza o contador. */
function aplicarPesquisa(caixa) {
  const id = caixa.dataset.lista
  const nomes = caixa.dataset.nomes.split('|')
  const termo = caixa.querySelector('input').value
  termos.set(id, termo)
  const itens = [...document.querySelectorAll(`#${CSS.escape(id)} > .item-lista`)]
  let visiveis = 0
  for (const li of itens) {
    const mostra = corresponde(li.dataset.pesquisa ?? '', termo)
    li.hidden = !mostra
    if (mostra) visiveis++
  }
  caixa.querySelector('.lista-contagem').textContent = rotuloContagem(visiveis, itens.length, nomes)
  const vazio = document.querySelector(`.lista-sem-resultados[data-lista="${CSS.escape(id)}"]`)
  if (vazio) vazio.hidden = visiveis > 0
}

/** Aplica os termos guardados às listas dentro de raiz (chamar depois de renderizar). */
export function aplicarPesquisas(raiz = document) {
  raiz.querySelectorAll('.lista-pesquisa').forEach(aplicarPesquisa)
}

/** Fecha os menus "⋯" abertos, exceto o indicado. */
function fecharMenus(exceto) {
  document.querySelectorAll('details.menu-acoes[open]').forEach(d => {
    if (d !== exceto) d.open = false
  })
}

let instaladas = false

/**
 * Liga os eventos das listas (uma vez, no arranque): pesquisa, e menus "⋯"
 * (um aberto de cada vez; fecham com Esc, clique fora ou ao escolher uma ação).
 */
export function instalarListas() {
  if (instaladas) return
  instaladas = true

  document.addEventListener('input', (e) => {
    const caixa = e.target.closest?.('.lista-pesquisa')
    if (caixa) aplicarPesquisa(caixa)
  })

  // 'toggle' não sobe na árvore: apanhá-lo na captura.
  document.addEventListener('toggle', (e) => {
    if (e.target.matches?.('details.menu-acoes') && e.target.open) fecharMenus(e.target)
  }, true)

  document.addEventListener('click', (e) => {
    const menu = e.target.closest?.('details.menu-acoes')
    // Escolher uma ação (o onclick do botão já correu) ou "Cancelar" fecha o menu.
    if (menu && e.target.closest('.menu-acoes-item, .menu-acoes-fechar')) {
      menu.open = false
      return
    }
    if (!menu) fecharMenus(null)
  })

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    const aberto = document.querySelector('details.menu-acoes[open]')
    if (!aberto) return
    aberto.open = false
    aberto.querySelector('summary')?.focus()
  })
}
