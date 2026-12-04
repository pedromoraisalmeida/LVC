// Escape de dados vindos da base de dados ou do utilizador antes de entrarem em innerHTML.
// Regra: escapar uma única vez, no momento da interpolação no template.
// Nunca guardar nem passar a funções valores já escapados.

const ENTIDADES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escapa texto para HTML (conteúdo de elementos e valores de atributos entre aspas). */
export function escapeHtml(valor) {
  if (valor === null || valor === undefined) return ''
  return String(valor).replace(/[&<>"']/g, (c) => ENTIDADES[c])
}

/**
 * Argumento para um handler inline gerado (onclick="fn(${jsArg(x)})").
 * Primeiro escapa para JS (JSON.stringify, que também põe as aspas) e depois
 * para HTML, porque o browser descodifica o atributo antes de correr o JS.
 * O valor chega à função em bruto.
 */
export function jsArg(valor) {
  return escapeHtml(JSON.stringify(valor ?? null))
}
