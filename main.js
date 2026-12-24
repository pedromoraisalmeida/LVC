
// Este ficheiro é um módulo ES (tarefa 1.4). As funções chamadas pelos handlers
// inline (onclick, onsubmit, ...) são expostas em window no fim do ficheiro.
import { supabaseClient } from './src/supabase.js'
import { calculatePeriodDates } from './src/relatorio/periodos.js'
import { nivelAssiduidade, porAtleta, totais } from './src/relatorio/estatisticas.js'
import { escapeHtml, jsArg } from './src/ui/escape.js'
import { aplicarPesquisas, instalarListas, linhaLista, listaHtml } from './src/ui/lista.js'
import {
  adicionarTreinador, alertasDaEpoca, aprovarProposta, carregarEquipasEpocaAtual, criarEquipa, editarEquipa,
  epocaAtual, equipasDaEpoca, equipasPorAtender, listarContasTreinador, listarEpocas, listarEscaloes,
  minhasPropostas, mudarEstadoEquipa, proporEquipa, recusarProposta, retirarTreinador, treinadoresEpocaAtual,
} from './src/equipas/consultas.js'
import { etiquetaEstado, papelNaEquipa, rotuloEstado } from './src/equipas/estados.js'
import {
  acoesEquipa, epocaAceitaEquipas, equipasVisiveis, hojeLocal, mensagemErroEquipa,
  textoConfirmarArquivar, textoConfirmarDesarquivar, validarEquipa,
} from './src/equipas/gestao.js'
import {
  candidatosTreinador, contarEquipasPorConta, mensagemErroTreinador, podeGerirTreinadores,
  rotuloFalta, rotuloListaTreinadores, rotuloTreinadoresCurto, textoAvisoDashboard, textoAvisoEquipas, textoConfirmarRetirar,
  textoDepoisDeAdicionar, treinadoresEmFalta,
} from './src/equipas/treinadores.js'
import {
  ESCOLHER_DEPOIS, MOTIVO_MAX, epocaPorOmissao, epocasParaProposta, propostasParaMostrar, resumoParaCoordenador,
  rotuloProposta, rotuloRecusa, textoAvisoAprovadas, textoAvisoPropostas, textoAvisoPropostasEpoca,
  textoAvisoRecusa, textoDepoisDeAprovar, validarMotivo, validarSegundoTreinador,
} from './src/equipas/propostas.js'
import { POSICOES, atletasDoEvento, descricaoInscricao, nomePosicao } from './src/atletas/inscricoes.js'
import {
  NOTA_CONTACTO_INDISPONIVEL, NOTA_PESSOA_SO_LEITURA, anularSaida, contactoVazio, apagarAtleta, atletasVisiveis, atualizarAtleta, carregarAtletasEquipa,
  carregarContacto, carregarEquipaAtletas, criarAtletaInscrita, dependenciasAtleta, emVigor, entradaPorOmissao,
  formatarData, linhaAtleta, mensagemErroAtleta, podeApagarAtleta, registarSaida, resumoAtletas, saidaPorOmissao,
  textoConfirmarApagar, validarAtleta,
} from './src/atletas/gestao.js'
import {
  AVISO_APAGAR_FICHEIRO, COLUNAS_PREVIA, aImportar, bloqueioDuplicada, carregarPessoas, classificarLinhas,
  contarItens, equipasParaImportar, lerFicheiro, linhaImportacao, modeloCsv, nAtletas, notaLeitura,
} from './src/atletas/importacao.js'
import {
  carregarEventos, dataCurta, formatarHora, formatarHorario, hojeLisboa, linhaEvento, separarEventos, textoAnteriores,
} from './src/treinos/calendario.js'
import {
  DIAS_SEMANA, apagarSerie, carregarEventosSeries, carregarSeries, contarPorFazer, equipaAceitaSeries, gravarSerie,
  linhaSerie, mensagemErroTreinos, nTreinos, podeEditarCalendario, previsaoSerie, textoConfirmarApagarSerie,
  textosPrevisao, tituloSerie, validarSerie,
} from './src/treinos/series.js'
import {
  acoesTreino, alterarTreino, anularCancelamento, avisosNovaData, cancelarTreino, contarPresencas,
  mensagemErroExcecao, rotuloCancelar, textoAlterado, textoAvisoCancelar, textoConfirmarAnular, textoNotaAlterar,
  validarAlteracao, validarMotivoCancelamento,
} from './src/treinos/excecoes.js'
import {
  apagarPausa, carregarPausas, carregarSeriesDaEpoca, efeitoPausas, epocaEditavel, gravarPausa, linhaPausa,
  textoConfirmarApagarPausa, textosEfeito, validarPausa,
} from './src/treinos/pausas.js'
import {
  PAPEIS_GESTAO, acoesPermitidas, chamarAdminUsers, emailDeUsername, mensagemErroLogin, ordenarContas,
  outroPapel, papeisGeriveis,
} from './src/utilizadores/contas.js'

// Estado da app
let currentUser = null
let userTeams = []
let selectedTeam = null

// ============= AUTENTICAÇÃO =============

// Inicializar app - verificar se já há utilizador autenticado
async function initApp() {
  try {
    const { data: { user }, error } = await supabaseClient.auth.getUser()

    if (user) {
      currentUser = user
      showDashboard()
    } else {
      showLoginScreen()
    }
  } catch (error) {
    console.error("Erro ao inicializar:", error.message)
    showLoginScreen()
  }
}

// Login. Não há registo público: as contas são criadas na Gestão, pela Edge
// Function admin-users (tarefa 2.5).
window.handleAuth = async function(e) {
  e.preventDefault()

  const username = document.getElementById('username').value
  const password = document.getElementById('password').value
  const errorDiv = document.getElementById('authError')
  const successDiv = document.getElementById('authSuccess')
  const authBtn = document.getElementById('authBtn')

  errorDiv.style.display = 'none'
  successDiv.style.display = 'none'
  authBtn.disabled = true

  try {
    // O username vira email do Auth, sempre em minúsculas
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: emailDeUsername(username),
      password
    })

    if (error) throw error

    currentUser = data.user
    successDiv.textContent = '✅ Login realizado com sucesso!'
    successDiv.style.display = 'block'

    setTimeout(() => {
      showDashboard()
    }, 1000)
  } catch (error) {
    errorDiv.textContent = `❌ ${mensagemErroLogin(error)}`
    errorDiv.style.display = 'block'
  } finally {
    authBtn.disabled = false
  }
}

// Logout
window.handleLogout = async function() {
  try {
    await supabaseClient.auth.signOut()
    // O formulário de equipa fica fora dos ecrãs (3.3): fecha-se à parte
    closeTeamForm()
    currentUser = null
    userTeams = []
    selectedTeam = null

    showScreen('loginScreen')
  } catch (error) {
    console.error('Erro ao sair:', error)
    alert(`❌ Erro ao sair: ${error.message}`)
  }
}

// Mostrar tela de login
function showLoginScreen() {
  showScreen('loginScreen')
  const authForm = document.getElementById('authForm')
  if (authForm) authForm.reset()
}

// ============= NAVEGAÇÃO =============

// Mostrar Dashboard
async function showDashboard() {
  showScreen('dashboardScreen')

  if (currentUser) {
    document.getElementById('userEmail').textContent = currentUser.email
  }

  // O botão de gestão pode ter ficado de uma sessão anterior no mesmo separador
  // (o logout não recarrega a página): tira-se já e só volta se for super_admin
  // ou coordenador.
  document.getElementById('managementBtn')?.remove()
  const botaoEquipas = document.getElementById('teamsMgmtBtn')
  botaoEquipas.style.display = 'none'
  document.getElementById('dashboardAviso').style.display = 'none'
  document.getElementById('dashboardAvisoTreinadores').style.display = 'none'
  document.getElementById('dashboardAvisoPropostas').style.display = 'none'
  document.getElementById('proporEquipaBtn').style.display = 'none'
  document.getElementById('minhasPropostas').style.display = 'none'
  mostrarMensagemDashboard('')
  const pedidoAviso = ++avisoDashboardPedido

  // Carregar equipas
  await loadUserTeams()

  const papel = await meuPapel()
  if (papel === 'treinador' && pedidoAviso === avisoDashboardPedido) {
    document.getElementById('proporEquipaBtn').style.display = ''
    loadMinhasPropostas(pedidoAviso)
  }

  // Adicionar botão de gestão se for super_admin ou coordenador
  if (PAPEIS_GESTAO.includes(papel)) {
    botaoEquipas.style.display = ''
    loadDashboardAviso(pedidoAviso)
    if (!document.getElementById('managementBtn')) {
      const btn = document.createElement('button')
      btn.id = 'managementBtn'
      btn.className = 'btn-primary'
      btn.textContent = '⚙️ Gestão'
      btn.onclick = () => showManagement()
      // Fica nas ações do cabeçalho, antes do "Sair".
      document.querySelector('#dashboardScreen .header-acoes .btn-logout').before(btn)
    }
  }
}

// Mostrar Calendário
async function showCalendar(teamId) {
  showScreen('calendarScreen')
  selectedTeam = teamId
  const team = userTeams.find(t => t.team_id === teamId)
  if (team) {
    document.getElementById('teamName').textContent = team.team.nome

    // TODO: Mostrar botão de gerenciar eventos quando necessário
    const manageBtn = document.getElementById('manageEventsBtn')
    if (manageBtn) {
      manageBtn.style.display = 'none'
    }
  }

  // Carregar eventos
  await loadTeamEvents(teamId)
}

// Voltar ao Dashboard
function goToDashboard() {
  showDashboard()
}

// Voltar ao Calendário
function goToCalendar() {
  showCalendar(selectedTeam)
}

// Mostrar detalhes do evento
async function showEventDetails(eventId) {
  showScreen('eventDetailsScreen')
  closeCancelTrainingForm()
  closeChangeTrainingForm()
  mostrarMensagem('eventoMensagem', '')
  await loadEventDetails(eventId)
}

// Mostrar Presenças
async function showAttendance(eventId) {
  showScreen('attendanceScreen')
  await loadAttendance(eventId)
}

let epocaDoDashboard = null // época atual mostrada no dashboard

// Carregar as equipas da época atual (tarefa 2.2). O RLS decide quais: o
// treinador vê as que treina e as que propôs; coordenador e super_admin todas.
async function loadUserTeams() {
  const teamsContainer = document.getElementById('teamsContainer')
  const titulo = document.getElementById('teamsTitle')
  try {
    teamsContainer.innerHTML = '<p class="loading">Carregando equipas...</p>'
    titulo.textContent = 'Equipas'

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser()
    if (authError || !user) throw new Error('Utilizador não autenticado')

    const { data: perfil, error: perfilError } = await supabaseClient
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single()
    if (perfilError) throw perfilError

    const { epoca, equipas, equipasQueTreino } = await carregarEquipasEpocaAtual(supabaseClient, user.id)

    userTeams = equipas.map(t => ({
      team_id: t.id,
      role: papelNaEquipa(t.id, equipasQueTreino, perfil.role),
      team: t
    }))

    if (!epoca) {
      teamsContainer.innerHTML = '<p class="loading">Não há época atual definida</p>'
      return
    }

    titulo.textContent = `Equipas · Época ${epoca.nome}`
    epocaDoDashboard = epoca

    if (userTeams.length === 0) {
      teamsContainer.innerHTML = `<p class="loading">Nenhuma equipa na época ${escapeHtml(epoca.nome)}${
        perfil.role === 'treinador' ? '. Usa «Propor equipa» para propor uma.' : ''}</p>`
      return
    }

    // Lista compacta: tocar na equipa abre os eventos; a proposta pendente do
    // próprio treinador edita-se daqui (3.3). A etiqueta de estado só aparece
    // quando a equipa não está ativa.
    const minhaPendente = (t) => t.estado === 'pendente' && t.propostaPor === user.id
    const linhas = userTeams.map(ut => linhaLista({
      titulo: ut.team.nome,
      etiquetas: ut.team.estado === 'ativa' ? [] : [etiquetaEstado(ut.team.estado)],
      meta: [ut.team.escalaoNome, ut.role],
      abrir: `showCalendar(${jsArg(ut.team_id)})`,
      // Atletas (3.4): em todas as equipas, pendentes incluídas (A6)
      acoes: [
        ...(minhaPendente(ut.team)
          ? [{ rotulo: 'Editar', ariaLabel: `Editar proposta ${ut.team.nome}`, onclick: `editProposal(${jsArg(ut.team_id)})` }]
          : []),
        { rotulo: 'Atletas', ariaLabel: `Atletas de ${ut.team.nome}`, onclick: `showAthletes(${jsArg(ut.team_id)}, 'dashboard')` },
      ],
      atributos: { 'data-team-id': ut.team_id },
    }))
    teamsContainer.innerHTML = listaHtml({
      id: 'listaEquipasDashboard',
      linhas,
      nomes: ['equipa', 'equipas'],
      colunas: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto',
      rotuloPesquisa: 'Pesquisar equipa',
    })
    aplicarPesquisas(teamsContainer)
  } catch (error) {
    console.error('❌ Erro ao carregar equipas:', error.message)
    teamsContainer.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Eventos da equipa aberta no calendário
const calendario = { teamId: null, eventos: [], pedido: 0 }

async function loadTeamEvents(teamId) {
  const pedido = ++calendario.pedido
  const container = document.getElementById('eventsContainer')
  // Outra equipa: volta a esconder os anteriores (na mesma, mantém a escolha)
  if (calendario.teamId !== teamId) document.getElementById('calendarioMostrarAnteriores').checked = false
  calendario.teamId = teamId
  calendario.eventos = []
  container.innerHTML = '<p class="loading">Carregando eventos...</p>'
  try {
    const eventos = await carregarEventos(supabaseClient, teamId)
    if (pedido !== calendario.pedido) return
    calendario.eventos = eventos
    renderTeamEvents()
  } catch (error) {
    if (pedido !== calendario.pedido) return
    console.error('❌ Erro ao carregar eventos:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Lista compacta (4.2): de há 7 dias em diante; os anteriores só a pedido,
// numa 2.ª lista, do mais recente para o mais antigo.
function renderTeamEvents() {
  const container = document.getElementById('eventsContainer')
  const mostrarAnteriores = document.getElementById('calendarioMostrarAnteriores').checked
  const { recentes, anteriores } = separarEventos(calendario.eventos, hojeLisboa())
  const lista = (id, eventos) => listaHtml({
    id,
    linhas: eventos.map(e => linhaLista(linhaEvento(e))),
    nomes: ['evento', 'eventos'],
    colunas: '8rem 7.5rem minmax(0, 1fr) minmax(0, 1.4fr) 11rem',
    rotuloPesquisa: 'Pesquisar evento',
  })
  let html = ''
  if (calendario.eventos.length === 0) html = '<p class="loading">Nenhum evento agendado</p>'
  else if (recentes.length === 0) html = '<p class="loading">Nenhum evento nos últimos 7 dias nem agendado</p>'
  else html = lista('listaEventos', recentes)
  if (anteriores.length > 0) {
    html += mostrarAnteriores
      ? `<h3 class="lista-titulo">Anteriores</h3>${lista('listaEventosAnteriores', anteriores)}`
      : `<p class="form-nota">${escapeHtml(textoAnteriores(anteriores.length))}</p>`
  }
  container.innerHTML = html
  aplicarPesquisas(container)
}

// Evento aberto no detalhe. contexto: o que a janela "Alterar" precisa.
const detalheEvento = { evento: null, podeEditar: false, presencas: 0, contexto: null, pedido: 0 }

const BOTOES_TREINO = {
  alterar: '<button type="button" id="alterarTreinoBtn" class="btn-secondary" onclick="showChangeTrainingForm()">✏️ Alterar este treino</button>',
  cancelar: '<button type="button" id="cancelarTreinoBtn" class="btn-secondary perigo" onclick="showCancelTrainingForm()">🚫 Cancelar treino</button>',
  anular: '<button type="button" id="anularCancelamentoBtn" class="btn-secondary" onclick="undoCancelTraining()">↩️ Anular cancelamento</button>',
}

// Carregar detalhes do evento
async function loadEventDetails(eventId) {
  const pedido = ++detalheEvento.pedido
  Object.assign(detalheEvento, { evento: null, podeEditar: false, presencas: 0, contexto: null })
  try {
    const container = document.getElementById('eventDetailsContainer')
    container.innerHTML = '<p class="loading">Carregando...</p>'

    const { data, error } = await supabaseClient
      .from('events')
      .select('*')
      .eq('id', eventId)
      .single()

    if (error) throw error

    const event = data
    const podeEditar = event.tipo === 'treino' && event.series_id
      ? await podeEditarCalendario(supabaseClient, event.team_id)
      : false
    if (pedido !== detalheEvento.pedido) return
    Object.assign(detalheEvento, { evento: event, podeEditar })
    const cancelado = event.estado === 'cancelado'
    const alterado = textoAlterado(event)
    const acoes = acoesTreino(event, podeEditar)

    const dataObj = new Date(event.data)
    const dataFormatada = dataObj.toLocaleDateString('pt-PT', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })

    const typeDisplay = event.tipo === 'treino' ? '🏋️ Treino' : '🎯 Jogo'

    let html = `
      <span class="event-type ${escapeHtml(event.tipo)}">${typeDisplay}</span>
      ${cancelado ? '<span class="etiqueta evento-cancelado">Cancelado</span>' : ''}
      ${alterado ? '<span class="etiqueta evento-alterado">Alterado</span>' : ''}
      <h2>${event.tipo === 'treino' ? 'Treino' : 'Jogo'}</h2>
      ${cancelado ? `
        <div class="previsao-aviso evento-nota" id="eventoCancelado">
          <p><strong>Motivo:</strong> ${escapeHtml(event.motivo_cancelamento)}</p>
          <p>Não conta para a assiduidade.</p>
        </div>` : ''}
      ${alterado ? `<p class="form-nota" id="eventoAlterado">${escapeHtml(alterado)}</p>` : ''}

      <div class="detail-section${cancelado ? ' cancelado' : ''}">
        <div class="detail-row">
          <label>Data</label>
          <value>${dataFormatada}</value>
        </div>
        <div class="detail-row">
          <label>Hora</label>
          <value>${escapeHtml(formatarHorario(event.hora_inicio, event.hora_fim) || 'N/A')}</value>
        </div>
        <div class="detail-row">
          <label>Local</label>
          <value>${escapeHtml(event.local || 'N/A')}</value>
        </div>
      </div>
    `

    if (event.adversario) {
      html += `
        <div class="detail-section">
          <div class="detail-row">
            <label>Adversário</label>
            <value>${escapeHtml(event.adversario)}</value>
          </div>
        </div>
      `
    }

    if (event.notas) {
      html += `
        <div class="detail-section">
          <label>Notas</label>
          <p style="margin-top: 10px; color: var(--text-light);">${escapeHtml(event.notas)}</p>
        </div>
      `
    }

    if (event.sets_nós !== null && event.sets_oponente !== null) {
      const confirmed = event.resultado_confirmado ? '<span class="result-confirmed">✅ Confirmado</span>' : ''
      html += `
        <div class="detail-section">
          <h3>Resultado ${confirmed}</h3>
          <div class="result-section">
            <div class="sets-display">
              <div class="team-set">
                <div class="set-label">Nós</div>
                <div class="set-value">${escapeHtml(event.sets_nós)}</div>
              </div>
              <div class="set-divider">×</div>
              <div class="team-set">
                <div class="set-label">${escapeHtml(event.adversario || 'Adversário')}</div>
                <div class="set-value">${escapeHtml(event.sets_oponente)}</div>
              </div>
            </div>
          </div>
        </div>
      `
    }

    if (acoes.length > 0) {
      html += `<div class="evento-acoes">${acoes.map(a => BOTOES_TREINO[a]).join('')}</div>`
    }

    html += `
      <div style="display: flex; gap: 10px; margin-top: 30px;">
        <button class="btn-primary" style="flex: 1;" onclick="showAttendance(${jsArg(event.id)})">📋 Ver Presenças</button>
        <button class="btn-primary" style="flex: 1; background: var(--primary-dark);" onclick="goToCalendar()">← Voltar</button>
      </div>
    `

    container.innerHTML = html
  } catch (error) {
    if (pedido !== detalheEvento.pedido) return
    console.error('❌ Erro ao carregar detalhes:', error.message)
    document.getElementById('eventDetailsContainer').innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// --- Cancelar, anular e alterar um treino da série (4.3) ---

const treinoAberto = () => (detalheEvento.podeEditar ? detalheEvento.evento : null)

function renderAvisoCancelar() {
  const n = detalheEvento.presencas
  const aviso = document.getElementById('cancelTrainingAviso')
  aviso.textContent = n > 0 ? `⚠️ ${textoAvisoCancelar(n)}` : ''
  aviso.style.display = n > 0 ? 'block' : 'none'
  document.getElementById('cancelTrainingBtn').textContent = rotuloCancelar(n)
}

async function showCancelTrainingForm() {
  const evento = treinoAberto()
  if (!evento || evento.estado !== 'agendado') return
  try {
    const n = await contarPresencas(supabaseClient, evento.id)
    if (detalheEvento.evento !== evento) return
    detalheEvento.presencas = n
  } catch (error) {
    alert(`❌ ${mensagemErroExcecao(error)}`)
    return
  }
  document.getElementById('cancelTrainingNota').textContent =
    `${dataCurta(evento.data)} · ${formatarHorario(evento.hora_inicio, evento.hora_fim)}. ` +
    'O treino continua no calendário, como cancelado.'
  document.getElementById('cancelTrainingMotivo').value = ''
  mostrarErroJanela('cancelTrainingErro', '')
  renderAvisoCancelar()
  document.getElementById('cancelTrainingFormContainer').style.display = 'flex'
  document.getElementById('cancelTrainingMotivo').focus()
}

function closeCancelTrainingForm() {
  document.getElementById('cancelTrainingFormContainer').style.display = 'none'
}

async function cancelTraining(ev) {
  ev.preventDefault()
  const evento = treinoAberto()
  const botao = document.getElementById('cancelTrainingBtn')
  if (!evento || botao.disabled) return
  const v = validarMotivoCancelamento(document.getElementById('cancelTrainingMotivo').value)
  if (!v.ok) {
    mostrarErroJanela('cancelTrainingErro', v.erro)
    return
  }
  botao.disabled = true
  try {
    // O aviso tem de corresponder às presenças que existem agora
    const n = await contarPresencas(supabaseClient, evento.id)
    if (n !== detalheEvento.presencas) {
      detalheEvento.presencas = n
      renderAvisoCancelar()
      mostrarErroJanela('cancelTrainingErro', 'As presenças deste treino mudaram entretanto. Confirma outra vez.')
      return
    }
    await cancelarTreino(supabaseClient, evento.id, v.motivo)
  } catch (error) {
    console.warn('Erro ao cancelar o treino:', error.message)
    mostrarErroJanela('cancelTrainingErro', mensagemErroExcecao(error))
    return
  } finally {
    botao.disabled = false
  }
  closeCancelTrainingForm()
  await loadEventDetails(evento.id)
  mostrarMensagem('eventoMensagem', 'Treino cancelado.')
}

async function undoCancelTraining() {
  const evento = treinoAberto()
  if (!evento || evento.estado !== 'cancelado') return
  try {
    const n = await contarPresencas(supabaseClient, evento.id)
    if (!confirm(textoConfirmarAnular(evento, n))) return
    const depois = await anularCancelamento(supabaseClient, evento.id)
    await loadEventDetails(evento.id)
    mostrarMensagem('eventoMensagem', 'Cancelamento anulado: o treino voltou a ficar agendado.' +
      (depois.alterado && !evento.alterado ? ' A série mudou entretanto, por isso ficou como alterado.' : ''))
  } catch (error) {
    alert(`❌ ${mensagemErroExcecao(error)}`)
  }
}

async function showChangeTrainingForm() {
  const evento = treinoAberto()
  if (!evento || evento.estado !== 'agendado') return
  let contexto, n
  try {
    const equipa = await carregarEquipaAtletas(supabaseClient, evento.team_id)
    const [pausas, eventos, total] = await Promise.all([
      carregarPausas(supabaseClient, equipa.epoca.id),
      carregarEventos(supabaseClient, evento.team_id),
      contarPresencas(supabaseClient, evento.id),
    ])
    contexto = { epoca: equipa.epoca, pausas, eventos }
    n = total
  } catch (error) {
    alert(`❌ ${mensagemErroExcecao(error)}`)
    return
  }
  if (detalheEvento.evento !== evento) return
  detalheEvento.contexto = contexto
  document.getElementById('changeTrainingNota').textContent = textoNotaAlterar(n)
  const data = document.getElementById('changeTrainingData')
  data.min = contexto.epoca.data_inicio
  data.max = contexto.epoca.data_fim
  data.value = evento.data
  document.getElementById('changeTrainingInicio').value = formatarHora(evento.hora_inicio)
  document.getElementById('changeTrainingFim').value = formatarHora(evento.hora_fim)
  document.getElementById('changeTrainingLocal').value = evento.local ?? ''
  previewChangeTraining()
  document.getElementById('changeTrainingFormContainer').style.display = 'flex'
}

function closeChangeTrainingForm() {
  document.getElementById('changeTrainingFormContainer').style.display = 'none'
}

// Avisos da nova data (outro treino, pausa): não impedem de guardar
function previewChangeTraining() {
  mostrarErroJanela('changeTrainingErro', '')
  const avisos = avisosNovaData(
    document.getElementById('changeTrainingData').value, detalheEvento.evento, detalheEvento.contexto)
  const caixa = document.getElementById('changeTrainingAvisos')
  caixa.innerHTML = avisos.map(a => `<p>⚠️ ${escapeHtml(a)}</p>`).join('')
  caixa.style.display = avisos.length > 0 ? 'block' : 'none'
  document.getElementById('changeTrainingBtn').textContent = avisos.length > 0 ? 'Guardar mesmo assim' : 'Guardar'
}

async function changeTraining(ev) {
  ev.preventDefault()
  const evento = treinoAberto()
  const botao = document.getElementById('changeTrainingBtn')
  if (!evento || !detalheEvento.contexto || botao.disabled) return
  const valor = (id) => document.getElementById(id).value
  const v = validarAlteracao({
    data: valor('changeTrainingData'),
    hora_inicio: valor('changeTrainingInicio'),
    hora_fim: valor('changeTrainingFim'),
    local: valor('changeTrainingLocal'),
  }, evento, detalheEvento.contexto.epoca)
  if (!v.ok) {
    mostrarErroJanela('changeTrainingErro', v.erro)
    return
  }
  if (!v.mudou) {
    closeChangeTrainingForm()
    return
  }
  botao.disabled = true
  try {
    await alterarTreino(supabaseClient, evento.id, v.valores)
  } catch (error) {
    console.warn('Erro ao alterar o treino:', error.message)
    mostrarErroJanela('changeTrainingErro', mensagemErroExcecao(error))
    return
  } finally {
    botao.disabled = false
  }
  closeChangeTrainingForm()
  await loadEventDetails(evento.id)
  mostrarMensagem('eventoMensagem', 'Treino alterado. Os outros treinos da série não mudaram.')
}

// Carregar presenças de um evento
async function loadAttendance(eventId) {
  try {
    const container = document.getElementById('attendanceContainer')
    container.innerHTML = '<p class="loading">Carregando presenças...</p>'

    // Get event details to show team members
    const { data: eventData, error: eventError } = await supabaseClient
      .from('events')
      .select('id, team_id, data, tipo, oponente, estado, teams(escalao)')
      .eq('id', eventId)
      .single()

    if (eventError) throw eventError
    const escalaoEvento = eventData.teams?.escalao ?? null
    // Cancelado (4.3): as presenças ficam guardadas, mas só se consultam
    const cancelado = eventData.estado === 'cancelado'
    const bloqueio = cancelado ? 'disabled' : ''

    // Inscrições da equipa do evento (desde a 2.3 a atleta é a pessoa e a
    // equipa vem de athlete_teams)
    const { data: inscricoesData, error: inscricoesError } = await supabaseClient
      .from('athlete_teams')
      .select('athlete_id, numero, posicoes, entrada_em, saida_em, athletes(nome)')
      .eq('team_id', eventData.team_id)

    if (inscricoesError) throw inscricoesError

    // Get attendances for this event
    const { data: attendanceData, error: attendanceError } = await supabaseClient
      .from('attendances')
      .select('athlete_id, status, justification_id, athletes(nome)')
      .eq('event_id', eventId)

    if (attendanceError) throw attendanceError

    // Inscritas na data do evento, mais as que já têm presença marcada
    const athletesData = atletasDoEvento(inscricoesData, attendanceData, eventData.data)

    // Get justifications
    const { data: justificationsData, error: justificationsError } = await supabaseClient
      .from('justifications')
      .select('id, tipo, descricao')

    if (justificationsError) throw justificationsError

    // Build attendance map
    const attendanceMap = {}
    attendanceData.forEach(a => {
      attendanceMap[a.athlete_id] = { status: a.status, justification_id: a.justification_id }
    })

    // Render attendance list
    const html = `
      <h2>${eventData.tipo === 'treino' ? '🏋️ Presenças - Treino' : '🎯 Presenças - Jogo'}</h2>
      <p style="color: var(--text-light); margin-bottom: 20px;">
        ${new Date(eventData.data).toLocaleDateString('pt-PT')} ${eventData.adversario ? `vs ${escapeHtml(eventData.adversario)}` : ''}
      </p>
      ${cancelado ? `
        <p class="previsao-aviso evento-nota" id="presencasCancelado">Treino cancelado: as presenças estão guardadas, mas não contam para a assiduidade e não se podem mudar.</p>` : ''}
      <div class="attendance-list">
        ${athletesData.map(athlete => {
          const attendance = attendanceMap[athlete.id] || { status: 'não_marcado', justification_id: null }
          const justificationOptions = justificationsData.map(j =>
            `<option value="${escapeHtml(j.id)}" ${attendance.justification_id === j.id ? 'selected' : ''}>${escapeHtml(j.tipo)}</option>`
          ).join('')

          return `
            <div class="attendance-item">
              <div class="attendance-player">
                <div class="name">${escapeHtml(athlete.nome)}</div>
                <div class="position">${escapeHtml(descricaoInscricao(athlete, escalaoEvento))}</div>
              </div>
              <div class="attendance-status">
                <button class="status-btn ${attendance.status === 'confirmado' ? 'active present' : ''}" ${bloqueio}
                  onclick="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'confirmado', null)">
                  ✅ Presente
                </button>
                <button class="status-btn ${attendance.status === 'ausente' ? 'active absent' : ''}" ${bloqueio}
                  onclick="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'ausente', null)">
                  ❌ Falta
                </button>
                <button class="status-btn ${attendance.status === 'justificado' ? 'active justified' : ''}" ${bloqueio}
                  onclick="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'justificado', null)">
                  📝 Justif.
                </button>
              </div>
              ${attendance.status === 'justificado' ? `
                <select ${bloqueio} onchange="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'justificado', this.value)"
                  style="margin-top: 10px; padding: 6px; border-radius: 4px; border: 1px solid var(--border-color);">
                  <option value="">Escolher motivo...</option>
                  ${justificationOptions}
                </select>
              ` : ''}
            </div>
          `
        }).join('')}
      </div>
      <button class="btn-primary" onclick="goToCalendar()" style="margin-top: 30px;">← Voltar ao Calendário</button>
    `

    container.innerHTML = html
  } catch (error) {
    console.error('❌ Erro ao carregar presenças:', error.message)
    document.getElementById('attendanceContainer').innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Atualizar presença de um atleta
async function updateAttendance(eventId, athleteId, status, justificationId) {
  try {
    // Check if attendance record exists
    const { data: existingData, error: checkError } = await supabaseClient
      .from('attendances')
      .select('id, status')
      .eq('event_id', eventId)
      .eq('athlete_id', athleteId)

    if (checkError) throw checkError

    if (existingData && existingData.length > 0) {
      const existing = existingData[0]

      // Se clica no mesmo status (e sem justification), remove (DELETE)
      if (existing.status === status && !justificationId) {
        const { error: deleteError } = await supabaseClient
          .from('attendances')
          .delete()
          .eq('event_id', eventId)
          .eq('athlete_id', athleteId)

        if (deleteError) throw deleteError
      } else {
        // Se clica num status diferente, atualiza (UPDATE)
        const updateData = { status, confirmado_em: new Date() }
        if (justificationId) {
          updateData.justification_id = justificationId
        }

        const { error: updateError } = await supabaseClient
          .from('attendances')
          .update(updateData)
          .eq('event_id', eventId)
          .eq('athlete_id', athleteId)

        if (updateError) throw updateError
      }
    } else {
      // Se não existe, cria novo (INSERT)
      const insertData = {
        event_id: eventId,
        athlete_id: athleteId,
        status,
        marcado_em: new Date(),
        confirmado_em: new Date()
      }
      if (justificationId) {
        insertData.justification_id = justificationId
      }

      const { error: insertError } = await supabaseClient
        .from('attendances')
        .insert([insertData])

      if (insertError) throw insertError
    }

    // Reload attendance
    await loadAttendance(eventId)
  } catch (error) {
    console.error('❌ Erro ao atualizar presença:', error.message)
    alert(`Erro: ${error.message}`)
  }
}

// ============= GESTÃO DE UTILIZADORES (super_admin e coordenador) =============
// As contas são geridas pela Edge Function admin-users (tarefa 2.5). A interface
// só mostra as ações que a função aceita para cada conta (src/utilizadores/contas.js);
// quem decide é a função.

const ROTULO_PAPEL = {
  super_admin: '👑 Super Admin',
  coordenador: '📊 Coordenador',
  treinador: '🏋️ Treinador',
}

// users.role do utilizador atual; null se a conta estiver inativa ou sem perfil.
async function meuPapel() {
  if (!currentUser) return null
  const { data } = await supabaseClient
    .from('users')
    .select('role, ativo')
    .eq('id', currentUser.id)
    .maybeSingle()
  return data?.ativo ? data.role : null
}

// Username a partir do email do Auth (<username>@lvc.local)
function usernameDe(email) {
  return String(email || '').replace(/@lvc\.local$/i, '')
}

// Mostrar screen de gestão
async function showManagement() {
  // Só para super_admin e coordenador. É uma proteção da interface: quem impede
  // as alterações é a Edge Function (contas) e o RLS (equipas).
  if (!PAPEIS_GESTAO.includes(await meuPapel())) {
    await showDashboard()
    return
  }
  showScreen('managementScreen')
  await loadUsersList()
}

// Carregar lista de utilizadores. aviso: mensagem opcional a mostrar por cima.
async function loadUsersList(aviso) {
  try {
    const container = document.getElementById('usersListContainer')
    container.innerHTML = '<p class="loading">Carregando utilizadores...</p>'

    const eu = { id: currentUser?.id, role: await meuPapel() }

    const { data: users, error: usersError } = await supabaseClient
      .from('users')
      .select('id, email, role, nome, ativo')
      .order('email', { ascending: true })

    if (usersError) throw usersError

    // Equipas que cada utilizador treina na época atual (team_coaches)
    const teamData = await treinadoresEpocaAtual(supabaseClient)

    if (users.length === 0) {
      container.innerHTML = '<p class="loading">Nenhum utilizador</p>'
      return
    }

    // Agrupar equipas por utilizador
    const userTeamsMap = {}
    teamData.forEach(ut => {
      if (!userTeamsMap[ut.user_id]) {
        userTeamsMap[ut.user_id] = []
      }
      userTeamsMap[ut.user_id].push(ut.nome)
    })

    // Ações de cada conta (menu "⋯" com duas ou mais). As equipas que cada
    // conta treina mudam-se no ecrã "Equipas" (3.2); aqui são só de leitura.
    const acoes = (user) => {
      const a = acoesPermitidas(eu, user)
      const username = usernameDe(user.email)
      const lista = []
      if (a.papel) {
        const novo = outroPapel(user.role)
        lista.push({ rotulo: `Passar a ${novo}`, onclick: `alterarPapel(${jsArg(user.id)}, ${jsArg(username)}, ${jsArg(novo)})` })
      }
      if (a.repor) {
        lista.push({ rotulo: 'Repor password', onclick: `reporPassword(${jsArg(user.id)}, ${jsArg(username)})` })
      }
      if (a.desativar) {
        lista.push({ rotulo: 'Desativar', onclick: `desativarUtilizador(${jsArg(user.id)}, ${jsArg(username)})`, perigo: true })
      }
      if (a.reativar) {
        lista.push({ rotulo: 'Reativar', onclick: `reativarUtilizador(${jsArg(user.id)}, ${jsArg(username)})` })
      }
      return lista
    }

    const linhas = ordenarContas(users).map(user => {
      const username = usernameDe(user.email)
      const etiquetas = [{ texto: ROTULO_PAPEL[user.role] || user.role, classe: `papel-${user.role}` }]
      if (!user.ativo) etiquetas.push({ texto: 'Inativo', classe: 'conta-inativa' })
      return linhaLista({
        titulo: user.nome || username,
        etiquetas,
        meta: [
          { texto: username, classe: 'conta-username' },
          { texto: (userTeamsMap[user.id] || []).join(', ') || '—', classe: 'conta-equipas' },
        ],
        acoes: acoes(user),
        classe: user.ativo ? '' : 'inativa',
        atributos: { 'data-user-id': user.id, 'data-username': username },
      })
    })

    container.innerHTML = `
      ${aviso ? `<p class="success gestao-aviso">${escapeHtml(aviso)}</p>` : ''}
      ${listaHtml({
        id: 'listaUtilizadores',
        linhas,
        nomes: ['conta', 'contas'],
        colunas: 'minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1.7fr) 13rem',
        rotuloPesquisa: 'Pesquisar nome, username ou equipa',
      })}
    `
    aplicarPesquisas(container)
  } catch (error) {
    console.error('❌ Erro ao carregar utilizadores:', error.message)
    document.getElementById('usersListContainer').innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Mostrar form de criar novo utilizador. Sem password: a função gera uma.
async function showCreateUserForm() {
  const container = document.getElementById('usersListContainer')
  const papeis = papeisGeriveis(await meuPapel())

  const html = `
    <div class="create-user-form">
      <h2>Criar Novo Utilizador</h2>
      <form onsubmit="createUser(event)">
        <div class="form-group">
          <label for="newUsername">Username</label>
          <input type="text" id="newUsername" required minlength="3" maxlength="30"
            pattern="[A-Za-z0-9._\\-]+" autocapitalize="none" autocomplete="off" spellcheck="false"
            placeholder="ex.: joao.silva">
          <small>3 a 30 caracteres: letras, números, ponto, hífen e _. Fica em minúsculas.</small>
        </div>

        <div class="form-group">
          <label for="newName">Nome</label>
          <input type="text" id="newName" required placeholder="Nome completo">
        </div>

        <div class="form-group">
          <label for="newRole">Papel</label>
          <select id="newRole" required>
            ${papeis.map(p => `<option value="${p}">${ROTULO_PAPEL[p]}</option>`).join('')}
          </select>
        </div>

        <p class="form-nota">A password é gerada automaticamente e aparece uma única vez a seguir.</p>

        <button type="submit" id="createUserBtn" class="btn-primary" style="width: 100%;">Criar Utilizador</button>
        <button type="button" class="btn-primary" style="width: 100%; background: var(--text-light); margin-top: 10px;" onclick="loadUsersList()">Cancelar</button>
      </form>
    </div>
  `

  container.innerHTML = html
}

// Mostra uma password gerada pela função. É a única vez que aparece.
function mostrarPassword(titulo, username, password) {
  const container = document.getElementById('usersListContainer')
  container.innerHTML = `
    <div class="create-user-form password-unica">
      <h2>${escapeHtml(titulo)}</h2>
      <p>Username: <strong id="usernameGerado">${escapeHtml(username)}</strong></p>
      <div class="form-group">
        <label for="passwordGerada">Password</label>
        <input type="text" id="passwordGerada" readonly value="${escapeHtml(password)}">
      </div>
      <p class="form-nota">⚠️ Esta password só aparece agora. Copia-a e entrega-a à pessoa; depois deixa de estar disponível.</p>
      <button type="button" class="btn-primary" style="width: 100%;" onclick="copiarPassword()">📋 Copiar password</button>
      <p id="passwordCopiada" class="form-nota" aria-live="polite"></p>
      <button type="button" class="btn-primary" style="width: 100%; background: var(--text-light); margin-top: 10px;" onclick="loadUsersList()">Voltar à lista</button>
    </div>
  `
}

// Copia a password mostrada. Sem acesso à área de transferência, seleciona-a.
async function copiarPassword() {
  const input = document.getElementById('passwordGerada')
  const estado = document.getElementById('passwordCopiada')
  if (!input) return
  try {
    await navigator.clipboard.writeText(input.value)
    estado.textContent = '✅ Copiada.'
  } catch {
    input.focus()
    input.select()
    estado.textContent = 'Não foi possível copiar: a password está selecionada, copia-a à mão.'
  }
}

// Criar novo utilizador (Edge Function admin-users, ação criar)
async function createUser(event) {
  event.preventDefault()

  const username = document.getElementById('newUsername').value.trim().toLowerCase()
  const nome = document.getElementById('newName').value.trim()
  const papel = document.getElementById('newRole').value
  const botao = document.getElementById('createUserBtn')

  if (!username || !nome || !papel) {
    alert('Preenche todos os campos obrigatórios')
    return
  }

  botao.disabled = true
  try {
    const r = await chamarAdminUsers(supabaseClient, { acao: 'criar', username, nome, papel })
    mostrarPassword('✅ Utilizador criado', r.username || username, r.password)
  } catch (error) {
    alert(`Erro: ${error.message}`)
    botao.disabled = false
  }
}

// Repor a password (gera uma nova e mostra-a uma vez)
async function reporPassword(userId, username) {
  if (!confirm(`Repor a password de ${username}? A password atual deixa de funcionar.`)) return
  try {
    const r = await chamarAdminUsers(supabaseClient, { acao: 'repor_password', user_id: userId })
    mostrarPassword('🔑 Password reposta', username, r.password)
  } catch (error) {
    alert(`Erro: ${error.message}`)
  }
}

// Desativar uma conta: deixa de entrar e sai das equipas não arquivadas
async function desativarUtilizador(userId, username) {
  if (!confirm(`Desativar ${username}? A conta deixa de conseguir entrar e sai das equipas que treina.`)) return
  try {
    const r = await chamarAdminUsers(supabaseClient, { acao: 'desativar', user_id: userId })
    const n = r.equipas_removidas ?? 0
    await loadUsersList(`${username} desativado.${n ? ` Saiu de ${n} equipa(s).` : ''}`)
  } catch (error) {
    alert(`Erro: ${error.message}`)
  }
}

// Reativar uma conta (não volta a pôr a conta nas equipas)
async function reativarUtilizador(userId, username) {
  if (!confirm(`Reativar ${username}? A conta volta a conseguir entrar, mas não volta às equipas.`)) return
  try {
    await chamarAdminUsers(supabaseClient, { acao: 'reativar', user_id: userId })
    await loadUsersList(`${username} reativado.`)
  } catch (error) {
    alert(`Erro: ${error.message}`)
  }
}

// Mudar o papel entre treinador e coordenador (só super_admin)
async function alterarPapel(userId, username, papel) {
  if (!confirm(`Passar ${username} a ${papel}?`)) return
  try {
    await chamarAdminUsers(supabaseClient, { acao: 'alterar_papel', user_id: userId, papel })
    await loadUsersList(`${username} passou a ${papel}.`)
  } catch (error) {
    alert(`Erro: ${error.message}`)
  }
}

// ============= EQUIPAS DO COORDENADOR (tarefa 3.1) =============
// Lista por época, criar, editar, arquivar e desarquivar. Só para coordenador e
// super_admin; quem faz cumprir as regras são o RLS e os triggers de teams.

const gestaoEquipas = {
  epocas: [],
  escaloes: [],
  equipas: [],
  alertas: [], // teams_alertas da época escolhida (3.2)
  porAtender: [], // pendentes e aprovadas das épocas não acabadas (3.3)
  modo: 'gestao', // formulário de equipa: 'gestao' (ecrã Equipas) ou 'proposta' (dashboard, 3.3)
  editarId: null,
  aprovarId: null, // equipa aberta na janela "Aprovar proposta" (3.3)
  recusarId: null, // equipa aberta na janela "Recusar proposta" (3.3)
  treinadoresId: null, // equipa aberta na janela "Treinadores" (3.2)
  contas: [], // contas que podem treinar, lidas ao abrir a janela
  pedido: 0, // descarta respostas de uma época que entretanto deixou de estar escolhida
}

// epocaId (opcional, 3.3): época a mostrar; por omissão, a atual.
async function showTeamsManagement(epocaId) {
  if (!PAPEIS_GESTAO.includes(await meuPapel())) {
    await showDashboard()
    return
  }
  showScreen('teamsManagementScreen')
  closeTeamForm()
  closeCoachesForm()
  closeApproveForm()
  closeRejectForm()
  const container = document.getElementById('equipasListContainer')
  container.innerHTML = '<p class="loading">Carregando equipas...</p>'
  try {
    const [epocas, escaloes] = await Promise.all([
      listarEpocas(supabaseClient),
      listarEscaloes(supabaseClient),
    ])
    gestaoEquipas.epocas = epocas
    gestaoEquipas.escaloes = escaloes

    const select = document.getElementById('equipasEpoca')
    select.innerHTML = epocas.map(e =>
      `<option value="${escapeHtml(e.id)}">${escapeHtml(e.nome)}${e.atual ? ' (atual)' : ''}</option>`
    ).join('')
    const pedida = typeof epocaId === 'string' ? epocas.find(e => e.id === epocaId) : null
    select.value = (pedida ?? epocas.find(e => e.atual) ?? epocas[0])?.id ?? ''

    preencherEscaloes(escaloes)
  } catch (error) {
    console.error('❌ Erro ao carregar épocas e escalões:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
    return
  }
  await loadTeamsManagement()
}

function preencherEscaloes(escaloes) {
  document.getElementById('teamFormEscalao').innerHTML =
    '<option value="">Escolhe o escalão</option>' +
    escaloes.map(e => `<option value="${escapeHtml(e.codigo)}">${escapeHtml(e.nome)}</option>`).join('')
}

// Carrega as equipas da época escolhida. aviso: mensagem opcional por cima.
async function loadTeamsManagement(aviso) {
  const container = document.getElementById('equipasListContainer')
  const epocaId = document.getElementById('equipasEpoca').value
  const epoca = gestaoEquipas.epocas.find(e => e.id === epocaId)
  const pedido = ++gestaoEquipas.pedido

  document.getElementById('novaEquipaBtn').style.display =
    epocaAceitaEquipas(epoca, hojeLocal()) ? '' : 'none'

  if (!epoca) {
    gestaoEquipas.equipas = []
    gestaoEquipas.alertas = []
    gestaoEquipas.porAtender = []
    container.innerHTML = '<p class="loading">Não há épocas definidas</p>'
    return
  }

  container.innerHTML = '<p class="loading">Carregando equipas...</p>'
  try {
    const [equipas, alertas, porAtender] = await Promise.all([
      equipasDaEpoca(supabaseClient, epoca.id),
      alertasDaEpoca(supabaseClient, epoca.id),
      equipasPorAtender(supabaseClient, hojeLocal()),
    ])
    if (pedido !== gestaoEquipas.pedido) return
    gestaoEquipas.equipas = equipas
    gestaoEquipas.alertas = alertas
    gestaoEquipas.porAtender = porAtender
    renderTeamsManagement(aviso)
  } catch (error) {
    if (pedido !== gestaoEquipas.pedido) return
    console.error('❌ Erro ao carregar equipas:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

function renderTeamsManagement(aviso) {
  const container = document.getElementById('equipasListContainer')
  const mostrarArquivadas = document.getElementById('equipasMostrarArquivadas').checked
  const todas = gestaoEquipas.equipas
  const lista = equipasVisiveis(todas, mostrarArquivadas)
  const nArquivadas = todas.filter(e => e.estado === 'arquivada').length

  // Ações de cada linha (menu "⋯"; a arquivada só tem "Desarquivar", na linha)
  const acao = (a, e) => ({
    aprovar: { rotulo: 'Aprovar', onclick: `showApproveForm(${jsArg(e.id)})` },
    recusar: { rotulo: 'Recusar', onclick: `showRejectForm(${jsArg(e.id)})`, perigo: true },
    editar: { rotulo: 'Editar', onclick: `editTeam(${jsArg(e.id)})` },
    treinadores: { rotulo: 'Treinadores', onclick: `showCoachesForm(${jsArg(e.id)})` },
    arquivar: { rotulo: 'Arquivar', onclick: `archiveTeam(${jsArg(e.id)})`, perigo: true },
    desarquivar: { rotulo: 'Desarquivar', onclick: `unarchiveTeam(${jsArg(e.id)})` },
  })[a]

  // 2.ª linha: escalão e, nas pendentes, quem propôs; nas outras, os
  // treinadores e quantos faltam (3.2/3.3)
  const detalhe = (e) => {
    if (e.estado === 'pendente') {
      return { texto: rotuloProposta(e.proponenteNome, e.criadoEm), classe: 'equipa-proposta' }
    }
    // O aviso vem primeiro, para não ficar cortado no telemóvel; sem
    // treinadores, basta o aviso.
    const falta = rotuloFalta(treinadoresEmFalta(e.estado, e.nTreinadores))
    const nomes = (e.treinadores ?? []).length === 0 && falta ? '' : rotuloTreinadoresCurto(e.treinadores)
    const partes = [
      falta ? `<span class="item-aviso equipa-falta">${escapeHtml(falta)}</span>` : '',
      nomes ? `<span class="equipa-treinadores">${escapeHtml(nomes)}</span>` : '',
    ].filter(Boolean)
    return { texto: `${falta ?? ''} ${nomes}`, html: partes.join(' · ') }
  }

  let html = typeof aviso === 'string' && aviso
    ? `<p class="success gestao-aviso">${escapeHtml(aviso)}</p>`
    : ''

  // Equipas ativas com menos de 2 treinadores (teams_alertas, A1)
  const avisoTreinadores = textoAvisoEquipas(gestaoEquipas.alertas)
  if (avisoTreinadores) {
    html += `<p class="aviso-treinadores" id="equipasAvisoTreinadores">${escapeHtml(avisoTreinadores)}</p>`
  }

  // Equipas aprovadas com menos de 2 treinadores (3.3): só passam a ativas com 2
  const avisoAprovadas = textoAvisoAprovadas(todas)
  if (avisoAprovadas) {
    html += `<p class="aviso-treinadores" id="equipasAvisoAprovadas">${escapeHtml(avisoAprovadas)}</p>`
  }

  // Propostas por aprovar nesta época e noutras (3.3)
  const epocaId = document.getElementById('equipasEpoca').value
  const pendentesAqui = todas.filter(e => e.estado === 'pendente').map(e => e.nome)
  const pendentesOutras = gestaoEquipas.porAtender
    .filter(e => e.estado === 'pendente' && e.epoca_id !== epocaId).length
  const avisoPropostas = textoAvisoPropostasEpoca(pendentesAqui, pendentesOutras)
  if (avisoPropostas) {
    html += `<p class="aviso-propostas" id="equipasAvisoPropostas">${escapeHtml(avisoPropostas)}</p>`
  }

  if (lista.length === 0) {
    html += `<p class="loading">${todas.length === 0
      ? 'Nenhuma equipa nesta época'
      : 'Só há equipas arquivadas nesta época'}</p>`
  } else {
    html += listaHtml({
      id: 'listaEquipasGestao',
      linhas: lista.map(e => linhaLista({
        titulo: e.nome,
        etiquetas: [etiquetaEstado(e.estado)],
        meta: [e.escalaoNome, detalhe(e)],
        acoes: [
          ...acoesEquipa(e.estado).map(a => acao(a, e)),
          ...(e.estado === 'arquivada'
            ? []
            : [{ rotulo: 'Atletas', onclick: `showAthletes(${jsArg(e.id)}, 'equipas')` }]),
          ...(equipaAceitaSeries(e.estado)
            ? [{ rotulo: 'Treinos', onclick: `showTrainingSeries(${jsArg(e.id)}, 'equipas')` }]
            : []),
        ],
        pesquisa: e.descricao ?? '',
        classe: e.estado === 'arquivada' ? 'arquivada' : '',
        atributos: { 'data-team-id': e.id },
      })),
      nomes: ['equipa', 'equipas'],
      colunas: 'minmax(0, 1.4fr) minmax(0, 0.8fr) minmax(0, 2.4fr) 6.5rem',
      rotuloPesquisa: 'Pesquisar equipa ou treinador',
    })
  }

  if (!mostrarArquivadas && nArquivadas > 0) {
    html += `<p class="form-nota">${nArquivadas === 1
      ? '1 equipa arquivada escondida.'
      : `${nArquivadas} equipas arquivadas escondidas.`}</p>`
  }
  container.innerHTML = html
  aplicarPesquisas(container)
}

// opcoes (3.3, formulário de proposta): epocas e epocaId para escolher a época
// (com uma só, fica como texto); textoEpoca em vez da época do ecrã Equipas;
// nota por baixo do título.
function abrirFormEquipa(titulo, equipa, opcoes = {}) {
  const textoEpoca = document.getElementById('teamFormEpoca')
  const grupoEpoca = document.getElementById('teamFormEpocaGrupo')
  const nota = document.getElementById('teamFormNota')
  const epocas = opcoes.epocas ?? []
  grupoEpoca.style.display = epocas.length > 1 ? '' : 'none'
  if (epocas.length > 0) {
    const select = document.getElementById('teamFormEpocaSelect')
    select.innerHTML = epocas.map(e =>
      `<option value="${escapeHtml(e.id)}">${escapeHtml(e.nome)}${e.atual ? ' (atual)' : ''}</option>`
    ).join('')
    select.value = opcoes.epocaId ?? epocas[0].id
    textoEpoca.textContent = epocas.length === 1 ? `Época ${epocas[0].nome}` : ''
  } else if (opcoes.textoEpoca !== undefined) {
    textoEpoca.textContent = opcoes.textoEpoca
  } else {
    const epoca = gestaoEquipas.epocas.find(e => e.id === document.getElementById('equipasEpoca').value)
    textoEpoca.textContent = epoca ? `Época ${epoca.nome}` : ''
  }
  textoEpoca.style.display = textoEpoca.textContent ? '' : 'none'
  nota.textContent = opcoes.nota ?? ''
  nota.style.display = opcoes.nota ? '' : 'none'
  document.getElementById('teamFormTitle').textContent = titulo
  document.getElementById('teamFormGuardar').textContent =
    gestaoEquipas.modo === 'proposta' && !gestaoEquipas.editarId ? 'Propor' : 'Guardar'
  document.getElementById('teamFormNome').value = equipa?.nome ?? ''
  document.getElementById('teamFormEscalao').value = equipa?.escalao ?? ''
  document.getElementById('teamFormDescricao').value = equipa?.descricao ?? ''
  const erro = document.getElementById('teamFormErro')
  erro.textContent = ''
  erro.style.display = 'none'
  document.getElementById('teamFormGuardar').disabled = false
  document.getElementById('teamFormContainer').style.display = 'flex'
  document.getElementById('teamFormNome').focus()
}

function showCreateTeamForm() {
  gestaoEquipas.modo = 'gestao'
  gestaoEquipas.editarId = null
  abrirFormEquipa('Nova Equipa', null)
}

function editTeam(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa) return
  gestaoEquipas.modo = 'gestao'
  gestaoEquipas.editarId = teamId
  abrirFormEquipa('Editar Equipa', equipa)
}

function closeTeamForm() {
  document.getElementById('teamFormContainer').style.display = 'none'
  gestaoEquipas.editarId = null
}

async function saveTeam(ev) {
  ev.preventDefault()
  const erro = document.getElementById('teamFormErro')
  const guardar = document.getElementById('teamFormGuardar')
  const mostrarErro = (texto) => {
    erro.textContent = `❌ ${texto}`
    erro.style.display = 'block'
  }

  const v = validarEquipa({
    nome: document.getElementById('teamFormNome').value,
    escalao: document.getElementById('teamFormEscalao').value,
    descricao: document.getElementById('teamFormDescricao').value,
  }, gestaoEquipas.escaloes.map(e => e.codigo))
  if (!v.ok) {
    mostrarErro(v.erro)
    return
  }

  guardar.disabled = true
  erro.style.display = 'none'
  if (gestaoEquipas.modo === 'proposta') {
    await guardarProposta(v.valores, mostrarErro)
    guardar.disabled = false
    return
  }
  try {
    let aviso
    if (gestaoEquipas.editarId) {
      await editarEquipa(supabaseClient, gestaoEquipas.editarId, v.valores)
      aviso = `Equipa ${v.valores.nome} guardada.`
    } else {
      const epocaId = document.getElementById('equipasEpoca').value
      await criarEquipa(supabaseClient, epocaId, v.valores)
      aviso = `Equipa ${v.valores.nome} criada: fica aprovada e passa a ativa quando tiver 2 treinadores.`
    }
    closeTeamForm()
    await loadTeamsManagement(aviso)
  } catch (error) {
    console.warn('Erro ao guardar a equipa:', error.message)
    mostrarErro(mensagemErroEquipa(error))
  } finally {
    guardar.disabled = false
  }
}

// Proposta do treinador (3.3): nova ou edição de uma pendente
async function guardarProposta(valores, mostrarErro) {
  try {
    let aviso
    if (gestaoEquipas.editarId) {
      await editarEquipa(supabaseClient, gestaoEquipas.editarId, valores)
      aviso = `Proposta ${valores.nome} guardada.`
    } else {
      const epocaId = document.getElementById('teamFormEpocaSelect').value
      await proporEquipa(supabaseClient, epocaId, valores)
      aviso = `Proposta ${valores.nome} enviada: fica pendente até o coordenador a aprovar.`
    }
    closeTeamForm()
    await showDashboard()
    mostrarMensagemDashboard(aviso)
  } catch (error) {
    console.warn('Erro ao guardar a proposta:', error.message)
    mostrarErro(mensagemErroEquipa(error))
  }
}

async function archiveTeam(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa || !confirm(textoConfirmarArquivar(equipa.nome))) return
  try {
    await mudarEstadoEquipa(supabaseClient, teamId, 'arquivada')
    await loadTeamsManagement(`Equipa ${equipa.nome} arquivada.`)
  } catch (error) {
    alert(`❌ ${mensagemErroEquipa(error)}`)
  }
}

async function unarchiveTeam(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa || !confirm(textoConfirmarDesarquivar(equipa.nome))) return
  try {
    const estado = await mudarEstadoEquipa(supabaseClient, teamId, 'aprovada')
    await loadTeamsManagement(`Equipa ${equipa.nome} desarquivada (${rotuloEstado(estado)}).`)
  } catch (error) {
    alert(`❌ ${mensagemErroEquipa(error)}`)
  }
}

// ============= APROVAR E RECUSAR PROPOSTAS (tarefa 3.3) =============
// Aprovar: o coordenador escolhe o 2.º treinador (A2) ou "Escolher depois"; a
// equipa com 2 treinadores passa logo a ativa (trigger). Recusar: arquivar com
// motivo obrigatório, que o treinador vê no dashboard.

function mostrarErroJanela(id, texto) {
  const el = document.getElementById(id)
  el.textContent = texto ? `❌ ${texto}` : ''
  el.style.display = texto ? 'block' : 'none'
}

async function showApproveForm(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa || equipa.estado !== 'pendente') return
  gestaoEquipas.aprovarId = teamId
  mostrarErroJanela('approveFormErro', '')
  document.getElementById('approveFormTitle').textContent = `Aprovar ${equipa.nome}`
  document.getElementById('approveBody').innerHTML = '<p class="loading">Carregando...</p>'
  document.getElementById('approveFormBtn').disabled = true
  document.getElementById('approveFormContainer').style.display = 'flex'
  try {
    gestaoEquipas.contas = await listarContasTreinador(supabaseClient)
    if (gestaoEquipas.aprovarId !== teamId) return
    renderApproveForm(equipa)
  } catch (error) {
    console.error('❌ Erro ao carregar as contas:', error.message)
    document.getElementById('approveBody').innerHTML = ''
    mostrarErroJanela('approveFormErro', mensagemErroTreinador(error))
  }
}

function renderApproveForm(equipa) {
  const epoca = gestaoEquipas.epocas.find(e => e.id === document.getElementById('equipasEpoca').value)
  const n = equipa.treinadores.length
  let html = `
    <p class="form-nota" id="approveInfo">
      ${escapeHtml(rotuloProposta(equipa.proponenteNome, equipa.criadoEm))}${epoca ? ` · Época ${escapeHtml(epoca.nome)}` : ''}
    </p>
    <p class="form-nota">${escapeHtml(rotuloListaTreinadores(equipa.treinadores))}</p>
    ${equipa.descricao ? `<p class="form-nota approve-descricao" id="approveDescricao">${escapeHtml(equipa.descricao)}</p>` : ''}
  `
  if (n >= 2) {
    html += '<p class="form-nota" id="approveCheia">Já tem 2 treinadores: fica ativa ao aprovar.</p>'
  } else {
    const candidatos = candidatosTreinador(
      gestaoEquipas.contas,
      equipa.treinadores.map(t => t.id),
      contarEquipasPorConta(gestaoEquipas.equipas),
    )
    html += `
      <div class="form-group">
        <label for="approveTreinador">${n === 0 ? 'Treinador' : '2.º treinador'}</label>
        <select id="approveTreinador">
          <option value="">Escolhe a conta</option>
          ${candidatos.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.rotulo)}</option>`).join('')}
          <option value="${ESCOLHER_DEPOIS}">Escolher depois (fica aprovada, não ativa)</option>
        </select>
      </div>
    `
  }
  document.getElementById('approveBody').innerHTML = html
  document.getElementById('approveFormBtn').disabled = false
}

function closeApproveForm() {
  document.getElementById('approveFormContainer').style.display = 'none'
  gestaoEquipas.aprovarId = null
}

async function approveTeam(ev) {
  ev.preventDefault()
  const equipa = gestaoEquipas.equipas.find(e => e.id === gestaoEquipas.aprovarId)
  if (!equipa) return
  const select = document.getElementById('approveTreinador')
  const escolha = select ? validarSegundoTreinador(select.value) : { ok: true, userId: null }
  if (!escolha.ok) {
    mostrarErroJanela('approveFormErro', escolha.erro)
    return
  }
  const botao = document.getElementById('approveFormBtn')
  botao.disabled = true
  mostrarErroJanela('approveFormErro', '')
  try {
    const estado = await aprovarProposta(supabaseClient, equipa.id, escolha.userId)
    const nTreinadores = equipa.treinadores.length + (escolha.userId ? 1 : 0)
    closeApproveForm()
    await loadTeamsManagement(textoDepoisDeAprovar(equipa.nome, estado, nTreinadores))
  } catch (error) {
    console.warn('Erro ao aprovar a proposta:', error.message)
    const texto = /treinador/i.test(error?.message ?? '') ? mensagemErroTreinador(error) : mensagemErroEquipa(error)
    // A proposta pode ter mudado (outro pedido, ou o treinador juntou-se e a
    // aprovação falhou): recarrega e volta a desenhar a janela
    const teamId = equipa.id
    await loadTeamsManagement()
    const atual = gestaoEquipas.equipas.find(e => e.id === teamId)
    if (gestaoEquipas.aprovarId !== teamId) return
    if (atual?.estado === 'pendente') {
      renderApproveForm(atual)
    } else {
      closeApproveForm()
      await loadTeamsManagement()
    }
    mostrarErroJanela('approveFormErro', texto)
    botao.disabled = false
  }
}

function showRejectForm(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa || equipa.estado !== 'pendente') return
  gestaoEquipas.recusarId = teamId
  mostrarErroJanela('rejectFormErro', '')
  document.getElementById('rejectFormTitle').textContent = `Recusar ${equipa.nome}`
  document.getElementById('rejectFormNota').textContent = textoAvisoRecusa(equipa.nome)
  const motivo = document.getElementById('rejectMotivo')
  motivo.value = ''
  motivo.maxLength = MOTIVO_MAX
  document.getElementById('rejectFormBtn').disabled = false
  document.getElementById('rejectFormContainer').style.display = 'flex'
  motivo.focus()
}

function closeRejectForm() {
  document.getElementById('rejectFormContainer').style.display = 'none'
  gestaoEquipas.recusarId = null
}

async function rejectTeam(ev) {
  ev.preventDefault()
  const equipa = gestaoEquipas.equipas.find(e => e.id === gestaoEquipas.recusarId)
  if (!equipa) return
  const v = validarMotivo(document.getElementById('rejectMotivo').value)
  if (!v.ok) {
    mostrarErroJanela('rejectFormErro', v.erro)
    return
  }
  const botao = document.getElementById('rejectFormBtn')
  botao.disabled = true
  mostrarErroJanela('rejectFormErro', '')
  try {
    await recusarProposta(supabaseClient, equipa.id, v.valor)
    closeRejectForm()
    await loadTeamsManagement(`Proposta ${equipa.nome} recusada.`)
  } catch (error) {
    console.warn('Erro ao recusar a proposta:', error.message)
    mostrarErroJanela('rejectFormErro', mensagemErroEquipa(error))
    botao.disabled = false
  }
}

// ============= TREINADORES DE CADA EQUIPA (tarefa 3.2) =============
// Janela "Treinadores" do ecrã Equipas: retirar e adicionar, uma conta de cada
// vez (trocar = retirar e adicionar). Os triggers de team_coaches recusam o 3.º
// treinador e põem a equipa aprovada a ativa quando chega aos 2; uma equipa
// ativa que perde um treinador continua ativa e aparece no aviso (A1).

async function showCoachesForm(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa || !podeGerirTreinadores(equipa.estado)) return
  gestaoEquipas.treinadoresId = teamId
  mostrarMensagemTreinadores('erro', '')
  mostrarMensagemTreinadores('aviso', '')
  document.getElementById('coachesFormTitle').textContent = `Treinadores de ${equipa.nome}`
  document.getElementById('coachesBody').innerHTML = '<p class="loading">Carregando...</p>'
  document.getElementById('coachesFormContainer').style.display = 'flex'
  try {
    gestaoEquipas.contas = await listarContasTreinador(supabaseClient)
    if (gestaoEquipas.treinadoresId !== teamId) return
    renderCoachesForm()
  } catch (error) {
    console.error('❌ Erro ao carregar as contas:', error.message)
    document.getElementById('coachesBody').innerHTML = ''
    mostrarMensagemTreinadores('erro', mensagemErroTreinador(error))
  }
}

function closeCoachesForm() {
  document.getElementById('coachesFormContainer').style.display = 'none'
  gestaoEquipas.treinadoresId = null
}

// tipo: 'erro' ou 'aviso'; texto vazio esconde
function mostrarMensagemTreinadores(tipo, texto) {
  const el = document.getElementById(tipo === 'erro' ? 'coachesFormErro' : 'coachesFormAviso')
  el.textContent = texto ? (tipo === 'erro' ? `❌ ${texto}` : texto) : ''
  el.style.display = texto ? 'block' : 'none'
}

function renderCoachesForm() {
  const equipa = gestaoEquipas.equipas.find(e => e.id === gestaoEquipas.treinadoresId)
  const corpo = document.getElementById('coachesBody')
  if (!equipa) {
    closeCoachesForm()
    return
  }
  const epoca = gestaoEquipas.epocas.find(e => e.id === document.getElementById('equipasEpoca').value)
  const falta = rotuloFalta(treinadoresEmFalta(equipa.estado, equipa.nTreinadores))
  const candidatos = candidatosTreinador(
    gestaoEquipas.contas,
    equipa.treinadores.map(t => t.id),
    contarEquipasPorConta(gestaoEquipas.equipas),
  )
  const cheia = equipa.treinadores.length >= 2

  let html = `
    <p class="form-nota" id="coachesInfo">
      ${epoca ? `Época ${escapeHtml(epoca.nome)} · ` : ''}<span class="team-estado-texto">${escapeHtml(rotuloEstado(equipa.estado))}</span>
      · ${equipa.treinadores.length}/2 treinadores
    </p>
    ${falta ? `<p class="equipa-falta">${escapeHtml(falta)}</p>` : ''}
  `
  html += equipa.treinadores.length === 0
    ? '<p class="form-nota">Ainda sem treinadores.</p>'
    : '<ul class="treinadores-lista">' + equipa.treinadores.map(t => `
        <li data-user-id="${escapeHtml(t.id)}">
          <span class="treinador-nome">${escapeHtml(t.nome)}</span>
          <button type="button" class="btn-delete" onclick="removeCoach(${jsArg(t.id)})">Retirar</button>
        </li>
      `).join('') + '</ul>'

  if (cheia) {
    html += '<p class="form-nota" id="coachesCheia">A equipa já tem 2 treinadores: retira um para trocar.</p>'
  } else if (candidatos.length === 0) {
    html += '<p class="form-nota">Não há mais contas ativas de treinador ou coordenador.</p>'
  } else {
    html += `
      <form id="coachesAddForm" onsubmit="addCoach(event)">
        <div class="form-group">
          <label for="coachesCandidato">Adicionar treinador</label>
          <select id="coachesCandidato" required>
            <option value="">Escolhe a conta</option>
            ${candidatos.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.rotulo)}</option>`).join('')}
          </select>
        </div>
        <button type="submit" id="coachesAddBtn" class="btn-primary">Adicionar</button>
      </form>
    `
  }
  corpo.innerHTML = html
}

// Recarrega as equipas (e o aviso) e volta a desenhar a janela
async function recarregarDepoisDeTreinadores(aviso) {
  await loadTeamsManagement()
  if (!gestaoEquipas.treinadoresId) return
  renderCoachesForm()
  mostrarMensagemTreinadores('aviso', aviso)
}

async function addCoach(ev) {
  ev.preventDefault()
  const equipa = gestaoEquipas.equipas.find(e => e.id === gestaoEquipas.treinadoresId)
  const userId = document.getElementById('coachesCandidato')?.value
  if (!equipa || !userId) return
  const botao = document.getElementById('coachesAddBtn')
  botao.disabled = true
  mostrarMensagemTreinadores('erro', '')
  mostrarMensagemTreinadores('aviso', '')
  const conta = gestaoEquipas.contas.find(c => c.id === userId)
  const nome = conta?.nome || usernameDe(conta?.email)
  try {
    const estado = await adicionarTreinador(supabaseClient, equipa.id, userId)
    await recarregarDepoisDeTreinadores(textoDepoisDeAdicionar(nome, equipa.nome, equipa.estado, estado))
  } catch (error) {
    console.warn('Erro ao adicionar o treinador:', error.message)
    // A lista pode ter mudado (outra pessoa adicionou um treinador): recarrega
    await recarregarDepoisDeTreinadores('')
    mostrarMensagemTreinadores('erro', mensagemErroTreinador(error))
  }
}

async function removeCoach(userId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === gestaoEquipas.treinadoresId)
  const treinador = equipa?.treinadores.find(t => t.id === userId)
  if (!treinador || !confirm(textoConfirmarRetirar(treinador.nome, equipa))) return
  mostrarMensagemTreinadores('erro', '')
  mostrarMensagemTreinadores('aviso', '')
  try {
    await retirarTreinador(supabaseClient, equipa.id, userId)
    await recarregarDepoisDeTreinadores(`${treinador.nome} deixou de treinar ${equipa.nome}.`)
  } catch (error) {
    console.warn('Erro ao retirar o treinador:', error.message)
    await recarregarDepoisDeTreinadores('')
    mostrarMensagemTreinadores('erro', mensagemErroTreinador(error))
  }
}

// Aviso no dashboard do coordenador e do super_admin (3.2, 3.3): equipas da
// época atual ativas (teams_alertas) ou aprovadas com menos de 2 treinadores,
// com ligação para o ecrã Equipas; e propostas de equipa por aprovar (épocas
// que ainda não acabaram), com ligação para a época da mais antiga.
// pedido: descarta a resposta se o dashboard entretanto voltou a ser mostrado
// (ex.: logout e login de outra conta no mesmo separador).
let avisoDashboardPedido = 0
let epocaDasPropostas = null
async function loadDashboardAviso(pedido) {
  const caixa = document.getElementById('dashboardAviso')
  try {
    const epoca = await epocaAtual(supabaseClient)
    const [alertas, porAtender] = await Promise.all([
      epoca ? alertasDaEpoca(supabaseClient, epoca.id) : [],
      equipasPorAtender(supabaseClient, hojeLocal()),
    ])
    if (pedido !== avisoDashboardPedido) return
    const resumo = resumoParaCoordenador(porAtender, epoca?.id)
    const textoTreinadores = textoAvisoDashboard(alertas.length, resumo.aprovadasSemTreinadores.length)
    const textoPropostas = textoAvisoPropostas(resumo.pendentes.length)
    epocaDasPropostas = resumo.epocaPropostas

    const linha = (id, idTexto, texto) => {
      document.getElementById(idTexto).textContent = texto ?? ''
      document.getElementById(id).style.display = texto ? '' : 'none'
    }
    linha('dashboardAvisoTreinadores', 'dashboardAvisoTexto', textoTreinadores)
    linha('dashboardAvisoPropostas', 'dashboardAvisoPropostasTexto', textoPropostas)
    caixa.style.display = textoTreinadores || textoPropostas ? '' : 'none'
  } catch (error) {
    // O aviso é acessório: um erro aqui não impede o dashboard
    console.warn('Aviso de treinadores e propostas indisponível:', error.message)
  }
}

// "Ver propostas": o ecrã Equipas na época da proposta mais antiga
async function showProposals() {
  await showTeamsManagement(epocaDasPropostas)
}

// ============= PROPOSTAS DO TREINADOR (tarefa 3.3) =============
// O treinador propõe equipas para a época atual ou futuras (o trigger força
// 'pendente' e associa-o como treinador), edita-as enquanto pendentes e vê as
// recusadas, com o motivo, na secção "As minhas propostas".

const propostas = {
  lista: [], // minhasPropostas (pendentes e arquivadas de épocas não acabadas)
  epocas: [], // épocas para as quais pode propor
}

async function loadMinhasPropostas(pedido) {
  const seccao = document.getElementById('minhasPropostas')
  const lista = document.getElementById('minhasPropostasLista')
  try {
    if (!currentUser) return
    const [todas, epoca] = await Promise.all([
      minhasPropostas(supabaseClient, currentUser.id, hojeLocal()),
      epocaAtual(supabaseClient),
    ])
    if (pedido !== avisoDashboardPedido) return
    propostas.lista = todas
    const mostrar = propostasParaMostrar(todas, epoca?.id)
    if (mostrar.length === 0) {
      seccao.style.display = 'none'
      return
    }
    // Lista compacta: a recusada mostra o motivo (até 2 linhas) e não tem ações
    lista.innerHTML = listaHtml({
      id: 'listaMinhasPropostas',
      linhas: mostrar.map(p => {
        const recusada = p.estado === 'arquivada'
        return linhaLista({
          titulo: p.nome,
          etiquetas: [recusada
            ? { texto: 'Recusada', classe: 'estado-recusada' }
            : etiquetaEstado('pendente')],
          meta: [p.escalaoNome, `Época ${p.epocaNome}`],
          nota: recusada ? rotuloRecusa(p.recusada_em, p.motivo_recusa) : '',
          notaClasse: 'proposta-recusa',
          acoes: recusada
            ? []
            : [{ rotulo: 'Editar', ariaLabel: `Editar proposta ${p.nome}`, onclick: `editProposal(${jsArg(p.id)})` }],
          classe: recusada ? 'recusada' : '',
          atributos: { 'data-team-id': p.id },
        })
      }),
      nomes: ['proposta', 'propostas'],
      colunas: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto',
      rotuloPesquisa: 'Pesquisar proposta',
    })
    aplicarPesquisas(lista)
    seccao.style.display = ''
  } catch (error) {
    console.warn('Propostas indisponíveis:', error.message)
  }
}

function mostrarMensagemDashboard(texto) {
  const el = document.getElementById('dashboardMensagem')
  el.textContent = texto ?? ''
  el.style.display = texto ? '' : 'none'
}

// Lê épocas e escalões para o formulário de proposta
async function prepararFormProposta() {
  const [epocas, escaloes] = await Promise.all([
    listarEpocas(supabaseClient),
    listarEscaloes(supabaseClient),
  ])
  propostas.epocas = epocasParaProposta(epocas, hojeLocal())
  gestaoEquipas.escaloes = escaloes
  preencherEscaloes(escaloes)
}

async function showProposeTeamForm() {
  mostrarMensagemDashboard('')
  try {
    await prepararFormProposta()
  } catch (error) {
    alert(`❌ ${mensagemErroEquipa(error)}`)
    return
  }
  if (propostas.epocas.length === 0) {
    alert('Não há épocas abertas a propostas (a atual ou futuras). Fala com o coordenador.')
    return
  }
  gestaoEquipas.modo = 'proposta'
  gestaoEquipas.editarId = null
  abrirFormEquipa('Propor equipa', null, {
    epocas: propostas.epocas,
    epocaId: epocaPorOmissao(propostas.epocas)?.id,
    nota: 'A proposta fica pendente até o coordenador a aprovar. Ficas associado como treinador.',
  })
}

async function editProposal(teamId) {
  mostrarMensagemDashboard('')
  const daLista = propostas.lista.find(p => p.id === teamId)
  const doCartao = userTeams.find(t => t.team_id === teamId)?.team
  const equipa = daLista ?? doCartao
  if (!equipa) return
  try {
    await prepararFormProposta()
  } catch (error) {
    alert(`❌ ${mensagemErroEquipa(error)}`)
    return
  }
  gestaoEquipas.modo = 'proposta'
  gestaoEquipas.editarId = teamId
  abrirFormEquipa('Editar proposta', equipa, {
    textoEpoca: daLista ? `Época ${daLista.epocaNome}` : epocaDoDashboard ? `Época ${epocaDoDashboard.nome}` : '',
    nota: 'Podes editar a proposta enquanto estiver pendente.',
  })
}

// ============= GERENCIAR EVENTOS =============

let editingEventId = null

// Função helper para mostrar uma screen
function showScreen(screenId) {
  try {
    // Esconder todas as screens
    const allScreens = [
      'loginScreen',
      'dashboardScreen',
      'calendarScreen',
      'eventDetailsScreen',
      'attendanceScreen',
      'managementScreen',
      'teamsManagementScreen',
      'athletesScreen',
      'importAthletesScreen',
      'trainingSeriesScreen',
      'seasonBreaksScreen',
      'eventsManagementScreen',
      'attendanceReportScreen'
    ]

    allScreens.forEach(id => {
      const screen = document.getElementById(id)
      if (screen) {
        screen.style.display = 'none'
        screen.style.visibility = 'hidden'
        screen.style.position = 'absolute'
        screen.style.left = '-9999px'
      }
    })

    // Mostrar screen pedida
    const screen = document.getElementById(screenId)
    if (screen) {
      screen.style.display = 'flex'
      screen.style.visibility = 'visible'
      screen.style.position = 'relative'
      screen.style.left = 'auto'
    }
  } catch (error) {
    console.error('Erro ao mudar screen:', error)
  }
}

// ============= ATLETAS DE UMA EQUIPA (tarefa 3.4) =============
// Treinador nas suas equipas (pendentes incluídas, A6), coordenador em todas.
// As regras estão no RLS e nos triggers; src/atletas/gestao.js tem as funções
// puras e as consultas.

const gestaoAtletas = {
  teamId: null,
  equipa: null,       // { id, nome, estado, escalao, escalaoNome, epoca }
  inscricoes: [],
  coordenador: false,
  origem: 'dashboard', // 'dashboard' | 'calendario' | 'equipas' (para o Voltar)
  editarId: null,      // atleta em edição (null = nova)
  contacto: null,      // { podeVer, existe } da atleta em edição
  removerId: null,
  pedido: 0,
}

async function showAthletes(teamId, origem = 'dashboard') {
  if (!teamId) return
  gestaoAtletas.teamId = teamId
  gestaoAtletas.origem = origem
  gestaoAtletas.equipa = null
  gestaoAtletas.inscricoes = []
  showScreen('athletesScreen')
  closeAthleteForm()
  closeRemoveAthleteForm()
  document.getElementById('atletasMostrarSaidas').checked = false
  document.getElementById('atletasEquipaNome').textContent = ''
  document.getElementById('atletasEquipaInfo').textContent = ''
  mostrarMensagemAtletas('')
  gestaoAtletas.coordenador = PAPEIS_GESTAO.includes(await meuPapel())
  await loadAthletes()
}

function showAthletesFromCalendar() {
  showAthletes(selectedTeam, 'calendario')
}

function goBackFromAthletes() {
  closeAthleteForm()
  closeRemoveAthleteForm()
  if (gestaoAtletas.origem === 'calendario') return showCalendar(gestaoAtletas.teamId)
  if (gestaoAtletas.origem === 'equipas') return showTeamsManagement(gestaoAtletas.equipa?.epoca?.id)
  return showDashboard()
}

function mostrarMensagemAtletas(texto) {
  const el = document.getElementById('atletasMensagem')
  el.textContent = texto ? `✅ ${texto}` : ''
  el.style.display = texto ? 'block' : 'none'
}

async function loadAthletes(aviso) {
  const pedido = ++gestaoAtletas.pedido
  const teamId = gestaoAtletas.teamId
  const container = document.getElementById('atletasListContainer')
  if (!gestaoAtletas.equipa) container.innerHTML = '<p class="loading">Carregando atletas...</p>'
  try {
    const [equipa, inscricoes] = await Promise.all([
      carregarEquipaAtletas(supabaseClient, teamId),
      carregarAtletasEquipa(supabaseClient, teamId),
    ])
    if (pedido !== gestaoAtletas.pedido) return
    gestaoAtletas.equipa = equipa
    gestaoAtletas.inscricoes = inscricoes
    if (typeof aviso === 'string') mostrarMensagemAtletas(aviso)
    // Numa equipa arquivada não se inscrevem atletas (trigger da 2.3).
    document.getElementById('novaAtletaBtn').style.display = equipa.estado === 'arquivada' ? 'none' : ''
    // Importar por CSV: só coordenador e super_admin, e não em equipas arquivadas.
    document.getElementById('importarAtletasBtn').style.display =
      gestaoAtletas.coordenador && equipa.estado !== 'arquivada' ? '' : 'none'
    renderAthletes()
  } catch (error) {
    if (pedido !== gestaoAtletas.pedido) return
    console.error('❌ Erro ao carregar atletas:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(mensagemErroAtleta(error))}</p>`
  }
}

function renderAthletes() {
  const { equipa, inscricoes, coordenador } = gestaoAtletas
  if (!equipa) return
  const hoje = hojeLocal()
  const container = document.getElementById('atletasListContainer')
  const mostrarSaidas = document.getElementById('atletasMostrarSaidas').checked

  document.getElementById('atletasEquipaNome').textContent = equipa.nome
  document.getElementById('atletasEquipaInfo').textContent = [
    equipa.escalaoNome,
    equipa.epoca?.nome ? `Época ${equipa.epoca.nome}` : '',
    equipa.estado !== 'ativa' ? rotuloEstado(equipa.estado) : '',
    resumoAtletas(inscricoes, hoje),
  ].filter(Boolean).join(' · ')

  const lista = atletasVisiveis(inscricoes, mostrarSaidas, hoje)
  const nSaidas = inscricoes.filter(i => !emVigor(i, hoje)).length
  let html = ''
  if (lista.length === 0) {
    html = `<p class="loading">${inscricoes.length === 0
      ? 'Ainda não há atletas inscritas. Usa «➕ Atleta» para adicionar.'
      : 'Não há atletas em vigor nesta equipa.'}</p>`
  } else {
    html = listaHtml({
      id: 'listaAtletas',
      linhas: lista.map(i => linhaLista(linhaAtleta(i, { escalao: equipa.escalao, coordenador, hoje }))),
      nomes: ['atleta', 'atletas'],
      colunas: 'minmax(0, 2fr) 3.5rem minmax(0, 1.6fr) 3.5rem 9rem',
      rotuloPesquisa: 'Pesquisar atleta',
    })
  }
  if (!mostrarSaidas && nSaidas > 0) {
    html += `<p class="form-nota">${nSaidas === 1
      ? '1 atleta que saiu escondida.'
      : `${nSaidas} atletas que saíram escondidas.`}</p>`
  }
  container.innerHTML = html
  aplicarPesquisas(container)
}

// --- Formulário nova/editar -------------------------------------------------

function preencherPosicoes(selecionadas = []) {
  const escalao = gestaoAtletas.equipa?.escalao
  document.getElementById('athletePosicoes').innerHTML = POSICOES.map(p => `
    <label class="posicao-opcao">
      <input type="checkbox" name="athletePosicao" value="${escapeHtml(p.codigo)}"${selecionadas.includes(p.codigo) ? ' checked' : ''}>
      <span>${escapeHtml(nomePosicao(p.codigo, escalao))}</span>
    </label>`).join('')
}

function preencherContacto(contacto) {
  document.getElementById('athleteEeNome').value = contacto?.ee_nome ?? ''
  document.getElementById('athleteEeTelefone').value = contacto?.ee_telefone ?? ''
  document.getElementById('athleteEeEmail').value = contacto?.ee_email ?? ''
}

// Mostra os campos do EE, ou a nota quando quem edita não os pode ver.
function mostrarContacto(podeVer, aberto) {
  const detalhes = document.getElementById('athleteContacto')
  document.getElementById('athleteContactoCampos').style.display = podeVer ? '' : 'none'
  const nota = document.getElementById('athleteContactoNota')
  nota.textContent = podeVer ? '' : NOTA_CONTACTO_INDISPONIVEL
  nota.style.display = podeVer ? 'none' : 'block'
  // Sem permissão, a secção fica aberta para a nota se ver.
  detalhes.open = podeVer ? Boolean(aberto) : true
}

// Nome e ano editáveis, ou só de leitura com a nota (quando can_edit_athlete
// é falso: a pessoa e o contacto do EE seguem a mesma regra).
function mostrarPessoaEditavel(editavel) {
  document.getElementById('athleteNome').disabled = !editavel
  document.getElementById('athleteAno').disabled = !editavel
  const nota = document.getElementById('athletePessoaNota')
  nota.textContent = editavel ? '' : NOTA_PESSOA_SO_LEITURA
  nota.style.display = editavel ? 'none' : 'block'
}

// Repõe os botões da janela (uma edição fechada a meio do carregamento podia
// deixá-los desativados).
function ativarBotoesAtleta() {
  document.getElementById('athleteFormGuardar').disabled = false
  document.getElementById('athleteFormGuardarOutra').disabled = false
}

function limparFormAtleta() {
  const equipa = gestaoAtletas.equipa
  ativarBotoesAtleta()
  mostrarPessoaEditavel(true)
  document.getElementById('athleteNome').value = ''
  document.getElementById('athleteNumero').value = ''
  document.getElementById('athleteAno').value = ''
  document.getElementById('athleteEntrada').value = entradaPorOmissao(equipa?.epoca, hojeLocal())
  preencherPosicoes([])
  preencherContacto(null)
  mostrarContacto(true, false)
  mostrarErroJanela('athleteFormErro', '')
}

function abrirFormAtleta() {
  document.getElementById('athleteFormContainer').style.display = 'flex'
  document.getElementById('athleteNome').focus()
}

function showCreateAthleteForm() {
  const equipa = gestaoAtletas.equipa
  if (!equipa || equipa.estado === 'arquivada') return
  gestaoAtletas.editarId = null
  gestaoAtletas.contacto = { podeVer: true, existe: false }
  document.getElementById('athleteFormTitle').textContent = 'Nova atleta'
  document.getElementById('athleteFormNota').textContent = `${equipa.nome} · ${equipa.escalaoNome}`
  document.getElementById('athleteFormGuardarOutra').style.display = ''
  limparFormAtleta()
  abrirFormAtleta()
}

async function editAthlete(athleteId) {
  const inscricao = gestaoAtletas.inscricoes.find(i => i.athlete_id === athleteId)
  if (!inscricao) return
  gestaoAtletas.editarId = athleteId
  gestaoAtletas.contacto = null
  document.getElementById('athleteFormTitle').textContent = 'Editar atleta'
  document.getElementById('athleteFormNota').textContent = inscricao.saida_em
    ? `Saída registada: último dia ${formatarData(inscricao.saida_em)}`
    : `${gestaoAtletas.equipa.nome} · ${gestaoAtletas.equipa.escalaoNome}`
  document.getElementById('athleteFormGuardarOutra').style.display = 'none'
  mostrarErroJanela('athleteFormErro', '')
  document.getElementById('athleteNome').value = inscricao.nome
  document.getElementById('athleteNumero').value = inscricao.numero ?? ''
  document.getElementById('athleteAno').value = inscricao.ano_nascimento ?? ''
  document.getElementById('athleteEntrada').value = inscricao.entrada_em ?? ''
  preencherPosicoes(inscricao.posicoes)
  preencherContacto(null)
  // Até se saber se pode alterar a pessoa e ver o contacto, o nome e o ano
  // ficam bloqueados e os campos do EE escondidos.
  mostrarContacto(false, false)
  document.getElementById('athleteNome').disabled = true
  document.getElementById('athleteAno').disabled = true
  document.getElementById('athletePessoaNota').style.display = 'none'
  document.getElementById('athleteContactoNota').textContent = 'A carregar…'
  const guardar = document.getElementById('athleteFormGuardar')
  guardar.disabled = true
  abrirFormAtleta()
  try {
    const { podeVer, existe, contacto } = await carregarContacto(supabaseClient, athleteId)
    if (gestaoAtletas.editarId !== athleteId) return
    gestaoAtletas.contacto = { podeVer, existe }
    preencherContacto(contacto)
    mostrarContacto(podeVer, existe && !contactoVazio(contacto))
    mostrarPessoaEditavel(podeVer)
  } catch (error) {
    if (gestaoAtletas.editarId !== athleteId) return
    console.error('❌ Erro ao carregar o contacto do EE:', error.message)
    // Sem saber, não se mexe no contacto; o resto grava-se na mesma.
    gestaoAtletas.contacto = { podeVer: false, existe: false }
    mostrarContacto(false, false)
    mostrarPessoaEditavel(false)
  } finally {
    if (gestaoAtletas.editarId === athleteId) guardar.disabled = false
  }
}

function closeAthleteForm() {
  document.getElementById('athleteFormContainer').style.display = 'none'
  gestaoAtletas.editarId = null
  ativarBotoesAtleta()
}

async function saveAthlete(ev, outra = false) {
  ev?.preventDefault?.()
  const equipa = gestaoAtletas.equipa
  if (!equipa) return
  const editarId = gestaoAtletas.editarId
  const inscricao = editarId ? gestaoAtletas.inscricoes.find(i => i.athlete_id === editarId) : null
  const validacao = validarAtleta({
    nome: document.getElementById('athleteNome').value,
    numero: document.getElementById('athleteNumero').value,
    ano_nascimento: document.getElementById('athleteAno').value,
    posicoes: [...document.querySelectorAll('#athletePosicoes input:checked')].map(c => c.value),
    entrada_em: document.getElementById('athleteEntrada').value,
    saida_em: inscricao?.saida_em ?? null,
    ee_nome: document.getElementById('athleteEeNome').value,
    ee_telefone: document.getElementById('athleteEeTelefone').value,
    ee_email: document.getElementById('athleteEeEmail').value,
  }, { anoAtual: new Date().getFullYear() })
  if (!validacao.ok) {
    mostrarErroJanela('athleteFormErro', validacao.erro)
    return
  }
  const valores = validacao.valores
  const botoes = ['athleteFormGuardar', 'athleteFormGuardarOutra'].map(id => document.getElementById(id))
  botoes.forEach(b => { b.disabled = true })
  mostrarErroJanela('athleteFormErro', '')
  try {
    if (editarId) {
      await atualizarAtleta(supabaseClient, {
        athleteId: editarId, teamId: equipa.id, valores, estadoContacto: gestaoAtletas.contacto,
      })
      closeAthleteForm()
      await loadAthletes(`${valores.nome} atualizada.`)
    } else {
      await criarAtletaInscrita(supabaseClient, { team_id: equipa.id, ...valores })
      if (outra) {
        limparFormAtleta()
        document.getElementById('athleteNome').focus()
      } else {
        closeAthleteForm()
      }
      await loadAthletes(`${valores.nome} adicionada.`)
    }
  } catch (error) {
    console.error('❌ Erro ao gravar a atleta:', error.message)
    mostrarErroJanela('athleteFormErro', mensagemErroAtleta(error, { numero: valores.numero }))
  } finally {
    botoes.forEach(b => { b.disabled = false })
  }
}

// --- Remover (= saída), anular saída e apagar ---------------------------------

function showRemoveAthleteForm(athleteId) {
  const inscricao = gestaoAtletas.inscricoes.find(i => i.athlete_id === athleteId)
  if (!inscricao) return
  gestaoAtletas.removerId = athleteId
  document.getElementById('removeAthleteTitle').textContent = `Remover ${inscricao.nome}`
  const campo = document.getElementById('removeAthleteSaida')
  campo.value = saidaPorOmissao(inscricao.entrada_em, hojeLocal())
  campo.min = inscricao.entrada_em ?? ''
  mostrarErroJanela('removeAthleteErro', '')
  document.getElementById('removeAthleteFormContainer').style.display = 'flex'
}

function closeRemoveAthleteForm() {
  document.getElementById('removeAthleteFormContainer').style.display = 'none'
  gestaoAtletas.removerId = null
}

async function removeAthlete(ev) {
  ev?.preventDefault?.()
  const athleteId = gestaoAtletas.removerId
  const inscricao = gestaoAtletas.inscricoes.find(i => i.athlete_id === athleteId)
  if (!inscricao) return
  const saida = document.getElementById('removeAthleteSaida').value
  if (!saida) {
    mostrarErroJanela('removeAthleteErro', 'Indica o último dia em que a atleta conta.')
    return
  }
  if (inscricao.entrada_em && saida < inscricao.entrada_em) {
    mostrarErroJanela('removeAthleteErro', `A saída não pode ser antes da entrada (${formatarData(inscricao.entrada_em)}).`)
    return
  }
  const botao = document.getElementById('removeAthleteBtn')
  botao.disabled = true
  try {
    await registarSaida(supabaseClient, athleteId, gestaoAtletas.teamId, saida)
    closeRemoveAthleteForm()
    await loadAthletes(`${inscricao.nome} removida (último dia: ${formatarData(saida)}).`)
  } catch (error) {
    console.error('❌ Erro ao remover a atleta:', error.message)
    mostrarErroJanela('removeAthleteErro', mensagemErroAtleta(error))
  } finally {
    botao.disabled = false
  }
}

async function undoAthleteExit(athleteId) {
  const inscricao = gestaoAtletas.inscricoes.find(i => i.athlete_id === athleteId)
  if (!inscricao) return
  if (!confirm(`Anular a saída de ${inscricao.nome}? Volta a contar nesta equipa.`)) return
  try {
    await anularSaida(supabaseClient, athleteId, gestaoAtletas.teamId)
    await loadAthletes(`Saída de ${inscricao.nome} anulada.`)
  } catch (error) {
    console.error('❌ Erro ao anular a saída:', error.message)
    alert(mensagemErroAtleta(error, { numero: inscricao.numero }))
  }
}

async function deleteAthlete(athleteId) {
  const inscricao = gestaoAtletas.inscricoes.find(i => i.athlete_id === athleteId)
  if (!inscricao || !gestaoAtletas.coordenador) return
  try {
    const dependencias = await dependenciasAtleta(supabaseClient, athleteId, gestaoAtletas.teamId)
    const pode = podeApagarAtleta({ nome: inscricao.nome, ...dependencias })
    if (!pode.ok) {
      // Sugere "Remover" (se ainda estiver em vigor).
      if (emVigor(inscricao, hojeLocal())) {
        if (confirm(`${pode.motivo}\n\nAbrir «Remover» agora?`)) showRemoveAthleteForm(athleteId)
      } else {
        alert(pode.motivo)
      }
      return
    }
    if (!confirm(textoConfirmarApagar(inscricao.nome))) return
    await apagarAtleta(supabaseClient, athleteId)
    await loadAthletes(`${inscricao.nome} apagada.`)
  } catch (error) {
    console.error('❌ Erro ao apagar a atleta:', error.message)
    alert(mensagemErroAtleta(error))
  }
}

// ============= TREINOS RECORRENTES (tarefa 4.2) =============
// Séries de treinos de uma equipa. Quem gera os treinos é a base de dados, ao
// gravar a série; src/treinos/series.js tem as funções puras (incluindo a
// previsão) e as consultas.

const gestaoSeries = {
  teamId: null,
  equipa: null,      // { id, nome, estado, escalaoNome, epoca }
  series: [],
  eventos: [],       // treinos de todas as séries da equipa
  pausas: [],
  podeEditar: false,
  origem: 'calendario', // 'calendario' | 'equipas' (para o Voltar)
  editarId: null,
  pedido: 0,
}

async function showTrainingSeries(teamId, origem = 'calendario') {
  if (!teamId) return
  Object.assign(gestaoSeries, {
    teamId, origem, equipa: null, series: [], eventos: [], pausas: [], podeEditar: false,
  })
  showScreen('trainingSeriesScreen')
  closeSeriesForm()
  document.getElementById('novaSerieBtn').style.display = 'none'
  document.getElementById('seriesEquipaNome').textContent = ''
  document.getElementById('seriesEquipaInfo').textContent = ''
  mostrarMensagem('seriesMensagem', '')
  document.getElementById('seriesListContainer').innerHTML = '<p class="loading">Carregando treinos...</p>'
  await loadSeries()
}

function showSeriesFromCalendar() {
  showTrainingSeries(selectedTeam, 'calendario')
}

function goBackFromSeries() {
  closeSeriesForm()
  if (gestaoSeries.origem === 'equipas') return showTeamsManagement(gestaoSeries.equipa?.epoca?.id)
  return showCalendar(gestaoSeries.teamId)
}

function mostrarMensagem(id, texto) {
  const el = document.getElementById(id)
  el.textContent = texto ? `✅ ${texto}` : ''
  el.style.display = texto ? 'block' : 'none'
}

async function loadSeries(aviso) {
  const pedido = ++gestaoSeries.pedido
  const teamId = gestaoSeries.teamId
  try {
    const [equipa, series, podeEditar] = await Promise.all([
      carregarEquipaAtletas(supabaseClient, teamId),
      carregarSeries(supabaseClient, teamId),
      podeEditarCalendario(supabaseClient, teamId),
    ])
    const [eventos, pausas] = await Promise.all([
      carregarEventosSeries(supabaseClient, series.map(s => s.id)),
      carregarPausas(supabaseClient, equipa.epoca.id),
    ])
    if (pedido !== gestaoSeries.pedido) return
    Object.assign(gestaoSeries, {
      equipa, series, eventos, pausas, podeEditar: podeEditar && equipaAceitaSeries(equipa.estado),
    })
    if (typeof aviso === 'string') mostrarMensagem('seriesMensagem', aviso)
    renderSeries()
  } catch (error) {
    if (pedido !== gestaoSeries.pedido) return
    console.error('❌ Erro ao carregar as séries de treinos:', error.message)
    document.getElementById('seriesListContainer').innerHTML =
      `<p class="loading">❌ Erro: ${escapeHtml(mensagemErroTreinos(error))}</p>`
  }
}

function renderSeries() {
  const { equipa, series, eventos, podeEditar } = gestaoSeries
  const hoje = hojeLisboa()
  const terminou = equipa.epoca.data_fim < hoje
  document.getElementById('novaSerieBtn').style.display = podeEditar && !terminou ? '' : 'none'
  document.getElementById('seriesEquipaNome').textContent = equipa.nome
  document.getElementById('seriesEquipaInfo').textContent = [
    equipa.escalaoNome,
    `Época ${equipa.epoca.nome}`,
    equipa.estado !== 'ativa' ? rotuloEstado(equipa.estado) : '',
  ].filter(Boolean).join(' · ')

  const porFazer = (id) =>
    eventos.filter(e => e.series_id === id && e.data >= hoje && e.estado === 'agendado').length
  let html
  if (series.length === 0) {
    html = `<p class="loading">Ainda não há treinos recorrentes.${podeEditar && !terminou ? ' Usa «➕ Série» para criar.' : ''}</p>`
  } else {
    html = listaHtml({
      id: 'listaSeries',
      linhas: series.map(s => linhaLista(linhaSerie(s, { nFuturos: porFazer(s.id), hoje, podeEditar }))),
      nomes: ['série', 'séries'],
      colunas: 'minmax(0, 1.6fr) minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) 6.5rem',
      rotuloPesquisa: 'Pesquisar série',
    })
  }
  if (!podeEditar) {
    html += `<p class="form-nota">${equipaAceitaSeries(equipa.estado)
      ? 'As séries só podem ser alteradas pelos treinadores com a equipa ativa, ou pelo coordenador.'
      : 'Só há treinos recorrentes em equipas aprovadas ou ativas.'}</p>`
  }
  const container = document.getElementById('seriesListContainer')
  container.innerHTML = html
  aplicarPesquisas(container)
}

function abrirFormSerie(titulo, serie) {
  document.getElementById('seriesFormTitle').textContent = titulo
  document.getElementById('seriesFormNota').textContent =
    `${gestaoSeries.equipa.nome} · Época ${gestaoSeries.equipa.epoca.nome}`
  document.getElementById('seriesDias').innerHTML = DIAS_SEMANA.map(d => `
    <label class="posicao-opcao">
      <input type="checkbox" value="${d.n}" aria-label="${escapeHtml(d.nome)}"${serie.dias_semana.includes(d.n) ? ' checked' : ''}>
      <span>${escapeHtml(d.curto)}</span>
    </label>`).join('')
  document.getElementById('seriesInicio').value = formatarHora(serie.hora_inicio)
  document.getElementById('seriesFim').value = formatarHora(serie.hora_fim)
  document.getElementById('seriesLocal').value = serie.local
  for (const [id, valor] of [['seriesDataInicio', serie.data_inicio], ['seriesDataFim', serie.data_fim]]) {
    const campo = document.getElementById(id)
    campo.min = gestaoSeries.equipa.epoca.data_inicio
    campo.max = gestaoSeries.equipa.epoca.data_fim
    campo.value = valor
  }
  document.getElementById('seriesSaltarPausas').checked = serie.saltar_pausas
  document.getElementById('seriesFormContainer').style.display = 'flex'
  previewSeries()
}

function showCreateSeriesForm() {
  const { equipa, podeEditar, series } = gestaoSeries
  if (!equipa || !podeEditar) return
  gestaoSeries.editarId = null
  abrirFormSerie('Nova série de treinos', {
    dias_semana: [], hora_inicio: '', hora_fim: '', local: series[0]?.local ?? '',
    data_inicio: equipa.epoca.data_inicio, data_fim: equipa.epoca.data_fim, saltar_pausas: true,
  })
}

function editSeries(id) {
  const serie = gestaoSeries.series.find(s => s.id === id)
  if (!serie || !gestaoSeries.podeEditar) return
  gestaoSeries.editarId = id
  abrirFormSerie('Editar série de treinos', serie)
}

function closeSeriesForm() {
  document.getElementById('seriesFormContainer').style.display = 'none'
  gestaoSeries.editarId = null
}

function lerFormSerie() {
  const valor = (id) => document.getElementById(id).value
  return validarSerie({
    dias_semana: [...document.querySelectorAll('#seriesDias input:checked')].map(c => c.value),
    hora_inicio: valor('seriesInicio'),
    hora_fim: valor('seriesFim'),
    local: valor('seriesLocal'),
    data_inicio: valor('seriesDataInicio'),
    data_fim: valor('seriesDataFim'),
    saltar_pausas: document.getElementById('seriesSaltarPausas').checked,
  }, gestaoSeries.equipa.epoca)
}

const eventosDaSerie = (id) => gestaoSeries.eventos.filter(e => e.series_id === id)

function previsaoDoForm(valores) {
  return previsaoSerie(valores, {
    pausas: gestaoSeries.pausas,
    hoje: hojeLisboa(),
    eventos: gestaoSeries.editarId ? eventosDaSerie(gestaoSeries.editarId) : [],
  })
}

// Pré-visualização (séries e pausas): resumo, detalhes e aviso das presenças
function previsaoHtml({ resumo, detalhes, aviso }) {
  return `
    <p class="previsao-resumo">${escapeHtml(resumo)}</p>
    ${detalhes.map(d => `<p>${escapeHtml(d)}</p>`).join('')}
    ${aviso ? `
      <div class="previsao-aviso">
        <p><strong>⚠️ ${escapeHtml(aviso.titulo)}</strong></p>
        <ul>${aviso.treinos.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
        ${aviso.nota ? `<p>${escapeHtml(aviso.nota)}</p>` : ''}
      </div>` : ''}`
}

function previewSeries() {
  mostrarErroJanela('seriesFormErro', '')
  const v = lerFormSerie()
  const criar = !gestaoSeries.editarId
  const guardar = document.getElementById('seriesFormGuardar')
  const p = v.ok ? previsaoDoForm(v.valores) : null
  document.getElementById('seriesPrevisao').innerHTML = p
    ? previsaoHtml(textosPrevisao(p, { edicao: !criar }))
    : `<p>${escapeHtml(v.erro)}</p>`
  // Uma série nova sem nenhum treino não serve para nada
  guardar.disabled = Boolean(p) && criar && p.total === 0
  guardar.textContent = p && criar && p.total > 0 ? `Criar ${nTreinos(p.total)}` : 'Guardar'
}

async function saveSeries(ev) {
  ev.preventDefault()
  const v = lerFormSerie()
  if (!v.ok) {
    mostrarErroJanela('seriesFormErro', v.erro)
    return
  }
  const editarId = gestaoSeries.editarId
  if (!editarId && previsaoDoForm(v.valores).total === 0) return
  const guardar = document.getElementById('seriesFormGuardar')
  if (guardar.disabled) return
  guardar.disabled = true
  let id
  try {
    id = await gravarSerie(supabaseClient, { id: editarId, teamId: gestaoSeries.teamId, valores: v.valores })
  } catch (error) {
    console.warn('Erro ao guardar a série:', error.message)
    mostrarErroJanela('seriesFormErro', mensagemErroTreinos(error))
    guardar.disabled = false
    return
  }
  guardar.disabled = false
  closeSeriesForm()
  // O número vem da base de dados, não da previsão. Se a contagem falhar, a
  // série está gravada à mesma.
  const n = await contarPorFazer(supabaseClient, id, hojeLisboa()).catch(() => null)
  await loadSeries(`Série ${tituloSerie(v.valores)} ${editarId ? 'guardada' : 'criada'}` +
    (n === null ? '.' : `: ${nTreinos(n)} por fazer no calendário.`))
}

async function deleteSeries(id) {
  const serie = gestaoSeries.series.find(s => s.id === id)
  if (!serie || !gestaoSeries.podeEditar) return
  if (!confirm(textoConfirmarApagarSerie(serie, eventosDaSerie(id), hojeLisboa()))) return
  try {
    await apagarSerie(supabaseClient, id)
    await loadSeries(`Série ${tituloSerie(serie)} apagada.`)
  } catch (error) {
    alert(`❌ ${mensagemErroTreinos(error)}`)
  }
}

// ============= PAUSAS DA ÉPOCA (tarefa 4.2) =============
// Só coordenador e super_admin (RLS de epoca_pausas). Uma pausa mexe nas
// séries de todas as equipas da época, por isso mostra-se o efeito antes.

const gestaoPausas = {
  epocas: [],
  pausas: [],
  series: [],   // séries da época que saltam pausas
  eventos: [],  // treinos dessas séries, de hoje em diante
  editarId: null,
  pedido: 0,
}

const epocaDasPausas = () =>
  gestaoPausas.epocas.find(e => e.id === document.getElementById('pausasEpoca').value)

async function showSeasonBreaks() {
  if (!PAPEIS_GESTAO.includes(await meuPapel())) {
    alert('❌ Só o coordenador gere as pausas da época')
    return
  }
  const epocaId = document.getElementById('equipasEpoca').value
  showScreen('seasonBreaksScreen')
  closeBreakForm()
  mostrarMensagem('pausasMensagem', '')
  document.getElementById('novaPausaBtn').style.display = 'none'
  const container = document.getElementById('pausasListContainer')
  container.innerHTML = '<p class="loading">Carregando pausas...</p>'
  try {
    const epocas = await listarEpocas(supabaseClient)
    gestaoPausas.epocas = epocas
    const select = document.getElementById('pausasEpoca')
    select.innerHTML = epocas.map(e =>
      `<option value="${escapeHtml(e.id)}">${escapeHtml(e.nome)}${e.atual ? ' (atual)' : ''}</option>`
    ).join('')
    select.value = (epocas.find(e => e.id === epocaId) ?? epocas.find(e => e.atual) ?? epocas[0])?.id ?? ''
  } catch (error) {
    console.error('❌ Erro ao carregar as épocas:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
    return
  }
  await loadBreaks()
}

function goBackFromBreaks() {
  closeBreakForm()
  return showTeamsManagement(document.getElementById('pausasEpoca').value)
}

async function loadBreaks(aviso) {
  const pedido = ++gestaoPausas.pedido
  const epoca = epocaDasPausas()
  const container = document.getElementById('pausasListContainer')
  mostrarMensagem('pausasMensagem', typeof aviso === 'string' ? aviso : '')
  document.getElementById('novaPausaBtn').style.display = 'none'
  if (!epoca) {
    container.innerHTML = '<p class="loading">Não há épocas definidas</p>'
    return
  }
  const hoje = hojeLisboa()
  const podeEditar = epocaEditavel(epoca, hoje)
  try {
    const [pausas, series] = await Promise.all([
      carregarPausas(supabaseClient, epoca.id),
      podeEditar ? carregarSeriesDaEpoca(supabaseClient, epoca.id) : [],
    ])
    const eventos = await carregarEventosSeries(supabaseClient, series.map(s => s.id), { desde: hoje })
    if (pedido !== gestaoPausas.pedido) return
    Object.assign(gestaoPausas, { pausas, series, eventos })
  } catch (error) {
    if (pedido !== gestaoPausas.pedido) return
    console.error('❌ Erro ao carregar as pausas:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(mensagemErroTreinos(error))}</p>`
    return
  }
  document.getElementById('novaPausaBtn').style.display = podeEditar ? '' : 'none'
  const { pausas } = gestaoPausas
  container.innerHTML = (pausas.length === 0
    ? '<p class="loading">Nenhuma pausa nesta época</p>'
    : listaHtml({
        id: 'listaPausas',
        linhas: pausas.map(p => linhaLista(linhaPausa(p, { podeEditar, hoje }))),
        nomes: ['pausa', 'pausas'],
        colunas: 'minmax(0, 1.4fr) minmax(0, 1.4fr) 6rem',
        rotuloPesquisa: 'Pesquisar pausa',
      })) + (podeEditar ? '' : '<p class="form-nota">Época terminada: só para consulta.</p>')
  aplicarPesquisas(container)
}

function abrirFormPausa(titulo, pausa) {
  const epoca = epocaDasPausas()
  document.getElementById('breakFormTitle').textContent = titulo
  document.getElementById('breakNome').value = pausa?.nome ?? ''
  document.getElementById('breakTipo').value = pausa?.tipo ?? 'ferias'
  for (const [id, valor] of [['breakInicio', pausa?.data_inicio], ['breakFim', pausa?.data_fim]]) {
    const campo = document.getElementById(id)
    campo.min = epoca.data_inicio
    campo.max = epoca.data_fim
    campo.value = valor ?? ''
  }
  document.getElementById('breakFormGuardar').disabled = false
  document.getElementById('breakFormContainer').style.display = 'flex'
  previewBreak()
}

function showCreateBreakForm() {
  if (!epocaEditavel(epocaDasPausas(), hojeLisboa())) return
  gestaoPausas.editarId = null
  abrirFormPausa('Nova pausa', null)
}

function editBreak(id) {
  const pausa = gestaoPausas.pausas.find(p => p.id === id)
  if (!pausa) return
  gestaoPausas.editarId = id
  abrirFormPausa('Editar pausa', pausa)
}

function closeBreakForm() {
  document.getElementById('breakFormContainer').style.display = 'none'
  gestaoPausas.editarId = null
}

function lerFormPausa() {
  const valor = (id) => document.getElementById(id).value
  return validarPausa({
    nome: valor('breakNome'),
    tipo: valor('breakTipo'),
    data_inicio: valor('breakInicio'),
    data_fim: valor('breakFim'),
  }, epocaDasPausas())
}

// Efeito de trocar a pausa id (null = nenhuma) por nova (null = apagar)
function efeitoDaPausa(id, nova) {
  const { pausas, series, eventos } = gestaoPausas
  const depois = pausas.filter(p => p.id !== id)
  if (nova) depois.push(nova)
  return efeitoPausas({ series, eventos, antes: pausas, depois, hoje: hojeLisboa() })
}

function previewBreak() {
  mostrarErroJanela('breakFormErro', '')
  const v = lerFormPausa()
  document.getElementById('breakPrevisao').innerHTML = v.ok
    ? previsaoHtml(textosEfeito(efeitoDaPausa(gestaoPausas.editarId, v.valores)))
    : `<p>${escapeHtml(v.erro)}</p>`
}

async function saveBreak(ev) {
  ev.preventDefault()
  const v = lerFormPausa()
  if (!v.ok) {
    mostrarErroJanela('breakFormErro', v.erro)
    return
  }
  const guardar = document.getElementById('breakFormGuardar')
  if (guardar.disabled) return
  guardar.disabled = true
  try {
    await gravarPausa(supabaseClient, {
      id: gestaoPausas.editarId, epocaId: epocaDasPausas().id, valores: v.valores,
    })
    closeBreakForm()
    await loadBreaks(`Pausa ${v.valores.nome} guardada.`)
  } catch (error) {
    console.warn('Erro ao guardar a pausa:', error.message)
    mostrarErroJanela('breakFormErro', mensagemErroTreinos(error))
  } finally {
    guardar.disabled = false
  }
}

async function deleteBreak(id) {
  const pausa = gestaoPausas.pausas.find(p => p.id === id)
  if (!pausa || !confirm(textoConfirmarApagarPausa(pausa, efeitoDaPausa(id, null)))) return
  try {
    await apagarPausa(supabaseClient, id)
    await loadBreaks(`Pausa ${pausa.nome} apagada.`)
  } catch (error) {
    alert(`❌ ${mensagemErroTreinos(error)}`)
  }
}

// Mostrar screen de gestão de eventos
async function showEventManagement() {
  showScreen('eventsManagementScreen')
  await loadEventsList()
}

// Carregar lista de eventos da equipa
async function loadEventsList() {
  try {
    if (!selectedTeam) {
      alert('❌ Nenhuma equipa selecionada')
      return
    }

    const { data, error } = await supabaseClient
      .from('events')
      .select('*')
      .eq('team_id', selectedTeam)
      .order('data', { ascending: true })

    if (error) throw error

    const container = document.getElementById('eventsListContainer')

    if (!data || data.length === 0) {
      container.innerHTML = '<p class="loading">Nenhum evento criado. <a href="#" onclick="showCreateEventForm(event)">Criar um!</a></p>'
      return
    }

    let html = ''
    data.forEach(event => {
      const eventDate = new Date(event.data)
      const formattedDate = eventDate.toLocaleDateString('pt-PT')
      const formattedTime = event.hora || '??:??'

      html += `
        <div class="event-item ${escapeHtml(event.tipo)}">
          <div class="event-info">
            <div class="event-title">
              <span class="event-type-badge ${escapeHtml(event.tipo)}">${event.tipo === 'jogo' ? '⚽ JOGO' : '🏐 TREINO'}</span>
              ${escapeHtml(event.titulo)}
            </div>
            <div class="event-meta">📅 ${formattedDate} às ${escapeHtml(formattedTime)}</div>
            <div class="event-meta">📍 ${escapeHtml(event.local || 'Local não especificado')}</div>
            ${event.adversario ? `<div class="event-meta">⚔️ vs ${escapeHtml(event.adversario)}</div>` : ''}
            ${event.descricao ? `<div class="event-meta">📝 ${escapeHtml(event.descricao)}</div>` : ''}
          </div>
          <div class="event-actions">
            <button class="btn-edit" onclick="editEvent(${jsArg(event.id)})">Editar</button>
            <button class="btn-delete" onclick="deleteEvent(${jsArg(event.id)})">Apagar</button>
          </div>
        </div>
      `
    })

    container.innerHTML = html
  } catch (error) {
    console.error('❌ Erro ao carregar eventos:', error)
    alert(`Erro: ${error.message}`)
  }
}

// Mostrar formulário de criar evento
window.showCreateEventForm = function(e) {
  if (e) e.preventDefault()

  editingEventId = null
  document.getElementById('eventFormTitle').textContent = 'Novo Evento'
  document.getElementById('eventTitle').value = ''
  document.getElementById('eventType').value = ''
  document.getElementById('eventDate').value = ''
  document.getElementById('eventTime').value = ''
  document.getElementById('eventLocation').value = ''
  document.getElementById('eventDescription').value = ''
  document.getElementById('eventOpponent').value = ''
  document.getElementById('eventOpponentGroup').style.display = 'none'
  document.getElementById('eventFormContainer').style.display = 'flex'
}

// Editar evento
async function editEvent(eventId) {
  try {
    const { data, error } = await supabaseClient
      .from('events')
      .select('*')
      .eq('id', eventId)

    if (error) throw error
    if (!data || data.length === 0) {
      alert('❌ Evento não encontrado')
      return
    }

    const event = data[0]
    editingEventId = eventId

    // Preencher formulário
    document.getElementById('eventFormTitle').textContent = 'Editar Evento'
    document.getElementById('eventTitle').value = event.titulo
    document.getElementById('eventType').value = event.tipo
    document.getElementById('eventDate').value = event.data
    document.getElementById('eventTime').value = event.hora
    document.getElementById('eventLocation').value = event.local || ''
    document.getElementById('eventDescription').value = event.descricao || ''
    document.getElementById('eventOpponent').value = event.adversario || ''

    // Mostrar/esconder campo adversário
    if (event.tipo === 'jogo') {
      document.getElementById('eventOpponentGroup').style.display = 'block'
    } else {
      document.getElementById('eventOpponentGroup').style.display = 'none'
    }

    document.getElementById('eventFormContainer').style.display = 'flex'
  } catch (error) {
    console.error('❌ Erro ao editar evento:', error)
    alert(`Erro: ${error.message}`)
  }
}

// Fechar formulário
window.closeEventForm = function() {
  document.getElementById('eventFormContainer').style.display = 'none'
  editingEventId = null
}

// Guardar evento (criar ou editar)
async function saveEvent(event) {
  event.preventDefault()

  try {
    if (!selectedTeam) {
      alert('❌ Nenhuma equipa selecionada')
      return
    }

    const eventData = {
      titulo: document.getElementById('eventTitle').value,
      tipo: document.getElementById('eventType').value,
      data: document.getElementById('eventDate').value,
      hora: document.getElementById('eventTime').value,
      local: document.getElementById('eventLocation').value,
      descricao: document.getElementById('eventDescription').value,
      adversario: document.getElementById('eventOpponent').value,
      team_id: selectedTeam
    }


    let result

    if (editingEventId) {
      // Editar evento existente
      const { error } = await supabaseClient
        .from('events')
        .update(eventData)
        .eq('id', editingEventId)

      if (error) throw error
    } else {
      // Criar novo evento
      const { error } = await supabaseClient
        .from('events')
        .insert([eventData])

      if (error) throw error
    }

    closeEventForm()
    await loadEventsList()
    alert('✅ Evento guardado!')
  } catch (error) {
    console.error('❌ Erro ao guardar evento:', error)
    alert(`Erro: ${error.message}`)
  }
}

// Apagar evento
async function deleteEvent(eventId) {
  if (!confirm('Tem a certeza que quer apagar este evento?')) {
    return
  }

  try {

    const { error } = await supabaseClient
      .from('events')
      .delete()
      .eq('id', eventId)

    if (error) throw error

    await loadEventsList()
    alert('✅ Evento apagado!')
  } catch (error) {
    console.error('❌ Erro ao apagar evento:', error)
    alert(`Erro: ${error.message}`)
  }
}

// Listener para mostrar/esconder campo de adversário
document.addEventListener('DOMContentLoaded', () => {
  instalarListas() // pesquisa e menus "⋯" das listas compactas
  const eventTypeSelect = document.getElementById('eventType')
  if (eventTypeSelect) {
    eventTypeSelect.addEventListener('change', () => {
      const opponentGroup = document.getElementById('eventOpponentGroup')
      if (eventTypeSelect.value === 'jogo') {
        opponentGroup.style.display = 'block'
      } else {
        opponentGroup.style.display = 'none'
      }
    })
  }
})

// ============= RELATÓRIO DE ASSIDUIDADE =============

let reportData = {
  attendances: [],
  teamId: null,
  period: 'mes'
}

// Mostrar screen de relatório
async function showAttendanceReport() {
  showScreen('attendanceReportScreen')

  // Não mostrar os números de uma consulta anterior
  reportData.attendances = []
  for (const id of ['kpiAverage', 'kpiPresent', 'kpiAbsent', 'kpiJustified']) {
    document.getElementById(id).textContent = '-'
  }
  document.getElementById('relatorioAtletas').innerHTML = '<p class="loading">Escolhe uma equipa</p>'

  // Preencher dropdown de equipas
  const teamSelect = document.getElementById('reportTeam')
  teamSelect.innerHTML = '<option value="">Escolhe equipa...</option>'

  userTeams.forEach(ut => {
    const option = document.createElement('option')
    option.value = ut.team_id
    option.textContent = ut.team.nome
    teamSelect.appendChild(option)
  })

  // Se há apenas uma equipa, selecionar automaticamente
  if (userTeams.length === 1) {
    teamSelect.value = userTeams[0].team_id
    // Carregar dados automaticamente
    await loadAttendanceReport()
  }
}

// Carregar dados de assiduidade
async function loadAttendanceReport() {
  try {
    const teamId = document.getElementById('reportTeam').value
    const period = document.getElementById('reportPeriod').value

    if (!teamId) {
      alert('❌ Seleciona uma equipa!')
      return
    }

    reportData.teamId = teamId
    reportData.period = period

    // Calcular datas do período
    const dates = calculatePeriodDates(period)

    // O !inner faz dos filtros em events filtros das presenças: sem ele, o
    // PostgREST só esvazia o evento embutido e devolve a presença na mesma.
    const { data, error } = await supabaseClient
      .from('attendances')
      .select(`
        id,
        athlete_id,
        event_id,
        status,
        athletes:athlete_id (id, nome),
        events:event_id!inner (id, data, tipo, team_id)
      `)
      .eq('events.team_id', teamId)
      .eq('events.estado', 'agendado') // os cancelados não contam (4.3)
      .gte('events.data', dates.start)
      .lte('events.data', dates.end)

    if (error) throw error

    // Uma resposta antiga não pode sobrepor-se à da escolha atual
    if (document.getElementById('reportTeam').value !== teamId ||
        document.getElementById('reportPeriod').value !== period) return

    reportData.attendances = data || []
    renderAttendanceReport()

  } catch (error) {
    console.error('❌ Erro ao carregar assiduidade:', error)
    alert(`Erro: ${error.message}`)
  }
}

// KPIs e lista por atleta (lista compacta)
function renderAttendanceReport() {
  const t = totais(reportData.attendances)
  document.getElementById('kpiAverage').textContent = `${t.media}%`
  document.getElementById('kpiPresent').textContent = t.presencas
  document.getElementById('kpiAbsent').textContent = t.faltas
  document.getElementById('kpiJustified').textContent = t.justificadas

  const container = document.getElementById('relatorioAtletas')
  const atletas = porAtleta(reportData.attendances)
  if (atletas.length === 0) {
    container.innerHTML = '<p class="loading">Sem marcações neste período</p>'
    return
  }

  const linhas = atletas.map(a => {
    const nivel = nivelAssiduidade(a.percentagem)
    return linhaLista({
      titulo: a.nome,
      etiquetas: [{ texto: `${a.percentagem}%`, classe: `assiduidade-${nivel}` }],
      meta: [
        {
          html: `<span class="barra-assiduidade" role="img" aria-label="${a.percentagem}% de assiduidade"><span class="barra-assiduidade-fill assiduidade-${nivel}" style="width: ${a.percentagem}%"></span></span>`,
          classe: 'parte-barra',
        },
        { texto: `✅ ${a.presencas}`, classe: 'parte-presencas' },
        { texto: `❌ ${a.faltas}`, classe: 'parte-faltas' },
        { texto: `📝 ${a.justificadas}`, classe: 'parte-justificadas' },
      ],
      atributos: { 'data-athlete-id': a.athleteId },
    })
  })

  container.innerHTML = listaHtml({
    id: 'listaAssiduidade',
    linhas,
    nomes: ['atleta', 'atletas'],
    rotuloPesquisa: 'Pesquisar atleta',
    colunas: 'minmax(0, 1.5fr) minmax(0, 2fr) 4.5rem 4.5rem 4.5rem 4rem',
  })
  aplicarPesquisas(container)
}

// ============= IMPORTAR ATLETAS POR CSV (coordenador e super_admin) =============
// O ficheiro é lido só no browser (src/atletas/importacao.js). Cada linha é
// classificada (nova, possível duplicada, com erro) e nada é gravado até
// confirmar; depois grava-se linha a linha com criarAtletaInscrita. Os dados
// do ficheiro ficam só em memória e são limpos no fim e ao sair do ecrã.

const importacao = {
  equipas: [],
  origem: 'equipas',      // 'equipas' | 'atletas' (para o Voltar)
  origemAtletas: null,    // origem do ecrã Atletas, para lá voltar
  ficheiro: null,         // { nome, codificacao, separador, linhas }
  contexto: null,         // { teamId, numerosOcupados, pessoas }
  itens: [],
  escolhidas: new Set(),  // linhas duplicadas a importar mesmo assim
  aGravar: false,
  pedido: 0,
}

function limparImportacao() {
  importacao.ficheiro = null
  importacao.contexto = null
  importacao.itens = []
  importacao.escolhidas = new Set()
  importacao.pedido++
  const input = document.getElementById('importarFicheiro')
  if (input) input.value = ''
  document.getElementById('importarPrevia').innerHTML = ''
  document.getElementById('importarBarra').style.display = 'none'
  mostrarErroJanela('importarErro', '')
}

function equipaDaImportacao() {
  const id = document.getElementById('importarEquipa').value
  return importacao.equipas.find(e => e.id === id) ?? null
}

async function showImportAthletes(teamId, origem = 'equipas') {
  // Limpa e bloqueia antes de qualquer espera: um ficheiro escolhido antes de
  // as equipas chegarem seria apagado a seguir.
  limparImportacao()
  const select = document.getElementById('importarEquipa')
  const input = document.getElementById('importarFicheiro')
  select.innerHTML = '<option value="">A carregar…</option>'
  select.disabled = true
  input.disabled = true
  document.getElementById('importarResumo').style.display = 'none'
  document.getElementById('importarResumo').innerHTML = ''
  document.getElementById('importarPassos').style.display = ''
  if (!PAPEIS_GESTAO.includes(await meuPapel())) {
    await showDashboard()
    return
  }
  importacao.origem = origem
  importacao.origemAtletas = origem === 'atletas' ? gestaoAtletas.origem : null
  showScreen('importAthletesScreen')
  try {
    importacao.equipas = await equipasParaImportar(supabaseClient, hojeLocal())
  } catch (error) {
    console.error('❌ Erro ao carregar equipas para importar:', error.message)
    select.innerHTML = ''
    mostrarErroJanela('importarErro', `Não foi possível carregar as equipas: ${mensagemErroEquipa(error)}`)
    return
  }
  select.disabled = false
  input.disabled = false
  if (importacao.equipas.length === 0) {
    select.innerHTML = '<option value="">Não há equipas por arquivar na época atual ou nas futuras</option>'
    return
  }
  select.innerHTML = '<option value="">Escolhe a equipa…</option>' + importacao.equipas.map(e =>
    `<option value="${escapeHtml(e.id)}">${escapeHtml(`${e.nome} · ${e.escalaoNome} · ${e.epoca.nome}`)}</option>`
  ).join('')
  select.value = importacao.equipas.some(e => e.id === teamId) ? teamId : ''
}

function showImportAthletesFromTeam() {
  showImportAthletes(gestaoAtletas.teamId, 'atletas')
}

function goBackFromImport() {
  if (importacao.aGravar) return
  limparImportacao()
  document.getElementById('importarResumo').innerHTML = ''
  if (importacao.origem === 'atletas' && gestaoAtletas.teamId) {
    return showAthletes(gestaoAtletas.teamId, importacao.origemAtletas ?? 'dashboard')
  }
  return showTeamsManagement()
}

function downloadImportTemplate() {
  const blob = new Blob([modeloCsv()], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'modelo-atletas.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function importFileChosen() {
  const input = document.getElementById('importarFicheiro')
  const ficheiro = input.files?.[0]
  mostrarErroJanela('importarErro', '')
  importacao.ficheiro = null
  importacao.itens = []
  importacao.escolhidas = new Set()
  if (!ficheiro) return renderImportPreview()
  const pedido = ++importacao.pedido
  try {
    const lido = lerFicheiro(new Uint8Array(await ficheiro.arrayBuffer()))
    if (pedido !== importacao.pedido) return
    if (!lido.ok) {
      input.value = ''
      mostrarErroJanela('importarErro', lido.erro)
      return renderImportPreview()
    }
    importacao.ficheiro = { nome: ficheiro.name, ...lido }
  } catch (error) {
    if (pedido !== importacao.pedido) return
    input.value = ''
    mostrarErroJanela('importarErro', `Não foi possível ler o ficheiro: ${error.message}`)
    return renderImportPreview()
  }
  await classificarImportacao()
}

async function importTeamChanged() {
  importacao.escolhidas = new Set()
  await classificarImportacao()
}

// Volta a classificar as linhas para a equipa escolhida (números ocupados e
// atletas existentes vêm da base de dados).
async function classificarImportacao() {
  const equipa = equipaDaImportacao()
  const container = document.getElementById('importarPrevia')
  importacao.itens = []
  if (!equipa || !importacao.ficheiro) return renderImportPreview()
  const pedido = ++importacao.pedido
  container.innerHTML = '<p class="loading">A verificar as linhas…</p>'
  document.getElementById('importarBarra').style.display = 'none'
  try {
    if (importacao.contexto?.teamId !== equipa.id) {
      const [inscricoes, pessoas] = await Promise.all([
        carregarAtletasEquipa(supabaseClient, equipa.id),
        carregarPessoas(supabaseClient, equipa.id),
      ])
      if (pedido !== importacao.pedido) return
      importacao.contexto = {
        teamId: equipa.id,
        numerosOcupados: new Set(inscricoes.filter(i => !i.saida_em && i.numero !== null).map(i => i.numero)),
        pessoas,
      }
    }
    importacao.itens = classificarLinhas(importacao.ficheiro.linhas, {
      anoAtual: new Date().getFullYear(),
      entradaEm: entradaPorOmissao(equipa.epoca, hojeLocal()),
      numerosOcupados: importacao.contexto.numerosOcupados,
      pessoas: importacao.contexto.pessoas,
    })
    renderImportPreview()
  } catch (error) {
    if (pedido !== importacao.pedido) return
    console.error('❌ Erro ao verificar a importação:', error.message)
    container.innerHTML = ''
    mostrarErroJanela('importarErro', `Não foi possível verificar as linhas: ${mensagemErroAtleta(error)}`)
  }
}

function renderImportPreview() {
  const container = document.getElementById('importarPrevia')
  const barra = document.getElementById('importarBarra')
  const { ficheiro, itens, escolhidas } = importacao
  const equipa = equipaDaImportacao()
  if (!ficheiro || !equipa || itens.length === 0) {
    container.innerHTML = ficheiro && !equipa ? '<p class="form-nota">Escolhe a equipa para ver a pré-visualização.</p>' : ''
    barra.style.display = 'none'
    return
  }
  const n = contarItens(itens)
  const seccao = (estado, titulo, nota = '') => {
    const lista = itens.filter(i => i.estado === estado)
    if (lista.length === 0) return ''
    return `
      <section class="importar-seccao" data-estado="${estado}">
        <h3>${escapeHtml(titulo)} (${lista.length})${nota ? ` <span class="form-nota">${escapeHtml(nota)}</span>` : ''}</h3>
        ${listaHtml({
          id: `importar-${estado}`,
          linhas: lista.map(i => linhaLista(linhaImportacao(i, {
            escalao: equipa.escalao,
            escolhida: escolhidas.has(i.linha),
            bloqueio: bloqueioDuplicada(i, itens, escolhidas),
          }))),
          nomes: ['linha', 'linhas'],
          colunas: COLUNAS_PREVIA,
          rotuloPesquisa: 'Pesquisar no ficheiro',
        })}
      </section>`
  }
  container.innerHTML = `
    <div class="importar-ficheiro">
      <strong>${escapeHtml(ficheiro.nome)}</strong> · ${nAtletas(itens.length)} · para ${escapeHtml(equipa.nome)}
      <p class="form-nota">${escapeHtml(notaLeitura(ficheiro))}</p>
    </div>
    <div class="importar-contagens">
      <span class="importar-contagem nova"><strong>${n.novas}</strong> ${n.novas === 1 ? 'nova' : 'novas'}</span>
      <span class="importar-contagem duplicada"><strong>${n.duplicadas}</strong> ${n.duplicadas === 1 ? 'possível duplicada' : 'possíveis duplicadas'}</span>
      <span class="importar-contagem erro"><strong>${n.erros}</strong> com erros</span>
    </div>
    ${seccao('nova', 'Novas')}
    ${seccao('duplicada', 'Possíveis duplicadas', 'Ficam de fora, a não ser que escolhas «Importar».')}
    ${seccao('erro', 'Com erros', 'Não são importadas: corrige o ficheiro e carrega-o de novo.')}`
  aplicarPesquisas(container)
  const total = aImportar(itens, escolhidas).length
  const botao = document.getElementById('importarConfirmar')
  botao.textContent = total > 0 ? `Importar ${nAtletas(total)}` : 'Nada para importar'
  botao.disabled = total === 0
  barra.style.display = ''
}

function toggleImportDuplicate(linha) {
  const item = importacao.itens.find(i => i.linha === linha)
  if (!item || item.estado !== 'duplicada') return
  if (importacao.escolhidas.has(linha)) importacao.escolhidas.delete(linha)
  else if (!bloqueioDuplicada(item, importacao.itens, importacao.escolhidas)) importacao.escolhidas.add(linha)
  renderImportPreview()
}

// "Importar outro ficheiro": volta ao início, com a mesma equipa e a mesma origem.
function restartImport() {
  limparImportacao()
  const resumo = document.getElementById('importarResumo')
  resumo.style.display = 'none'
  resumo.innerHTML = ''
  document.getElementById('importarPassos').style.display = ''
}

function cancelImport() {
  if (importacao.aGravar) return
  limparImportacao()
}

async function confirmImport() {
  const equipa = equipaDaImportacao()
  const linhas = aImportar(importacao.itens, importacao.escolhidas)
  if (!equipa || linhas.length === 0 || importacao.aGravar) return
  importacao.aGravar = true
  const botao = document.getElementById('importarConfirmar')
  const cancelar = document.querySelector('#importarBarra .btn-secondary')
  botao.disabled = true
  cancelar.disabled = true
  document.getElementById('importarEquipa').disabled = true
  document.getElementById('importarFicheiro').disabled = true
  const criadas = []
  const falhadas = []
  try {
    for (const [i, item] of linhas.entries()) {
      botao.textContent = `A gravar ${i + 1} de ${linhas.length}…`
      try {
        await criarAtletaInscrita(supabaseClient, { team_id: equipa.id, ...item.valores })
        criadas.push(item)
      } catch (error) {
        falhadas.push({ item, erro: mensagemErroAtleta(error, { numero: item.valores.numero }) })
      }
    }
  } finally {
    importacao.aGravar = false
    cancelar.disabled = false
    document.getElementById('importarEquipa').disabled = false
    document.getElementById('importarFicheiro').disabled = false
  }
  const naoImportadas = importacao.itens.length - linhas.length
  limparImportacao()
  renderImportSummary(equipa, criadas, falhadas, naoImportadas)
}

function renderImportSummary(equipa, criadas, falhadas, naoImportadas) {
  document.getElementById('importarPassos').style.display = 'none'
  const resumo = document.getElementById('importarResumo')
  const falhas = falhadas.length === 0 ? '' : `
    <p class="importar-resumo-falhas">⚠ ${falhadas.length === 1 ? '1 linha não foi gravada' : `${falhadas.length} linhas não foram gravadas`}:</p>
    <ul class="importar-falhas">
      ${falhadas.map(({ item, erro }) => `<li>Linha ${Number(item.linha)} · ${escapeHtml(item.nome)} · ${escapeHtml(erro)}</li>`).join('')}
    </ul>`
  resumo.innerHTML = `
    <p class="success">✅ ${criadas.length === 1 ? '1 atleta criada' : `${criadas.length} atletas criadas`} em ${escapeHtml(equipa.nome)} (${escapeHtml(equipa.escalaoNome)} · ${escapeHtml(equipa.epoca.nome)}).</p>
    ${naoImportadas > 0 ? `<p class="form-nota">${naoImportadas === 1 ? '1 linha ficou de fora' : `${naoImportadas} linhas ficaram de fora`} (duplicadas ou com erros).</p>` : ''}
    ${falhas}
    <p class="importar-aviso-ficheiro" role="note">🔒 ${escapeHtml(AVISO_APAGAR_FICHEIRO)}</p>
    <div class="form-actions">
      <button type="button" class="btn-primary" onclick="showAthletes(${jsArg(equipa.id)}, 'equipas')">Ver atletas da equipa</button>
      <button type="button" class="btn-secondary" onclick="restartImport()">Importar outro ficheiro</button>
    </div>`
  resumo.style.display = ''
}

// Exportar para Excel (placeholder por agora)
window.exportToExcel = function() {
  alert('📥 Exportação para Excel - Em desenvolvimento!')
}

// ============= HANDLERS INLINE =============
// Os atributos onclick/onsubmit do index.html e dos templates acima só veem
// globais, e as funções de topo de um módulo não o são. Ao chamar uma função
// nova a partir de um handler inline, acrescenta-a aqui (o teste
// tests/smoke/build.spec.mjs falha se faltar alguma).
Object.assign(window, {
  cancelTraining,
  changeTraining,
  closeCancelTrainingForm,
  closeChangeTrainingForm,
  previewChangeTraining,
  showCancelTrainingForm,
  showChangeTrainingForm,
  undoCancelTraining,
  closeBreakForm,
  closeSeriesForm,
  deleteBreak,
  deleteSeries,
  editBreak,
  editSeries,
  goBackFromBreaks,
  goBackFromSeries,
  loadBreaks,
  previewBreak,
  previewSeries,
  renderTeamEvents,
  saveBreak,
  saveSeries,
  showCreateBreakForm,
  showCreateSeriesForm,
  showEventDetails,
  showSeasonBreaks,
  showSeriesFromCalendar,
  showTrainingSeries,
  addCoach,
  cancelImport,
  confirmImport,
  downloadImportTemplate,
  goBackFromImport,
  importFileChosen,
  importTeamChanged,
  restartImport,
  showImportAthletes,
  showImportAthletesFromTeam,
  toggleImportDuplicate,
  closeAthleteForm,
  closeRemoveAthleteForm,
  deleteAthlete,
  editAthlete,
  goBackFromAthletes,
  removeAthlete,
  renderAthletes,
  saveAthlete,
  showAthletes,
  showAthletesFromCalendar,
  showCreateAthleteForm,
  showRemoveAthleteForm,
  undoAthleteExit,
  alterarPapel,
  archiveTeam,
  approveTeam,
  closeApproveForm,
  closeCoachesForm,
  closeRejectForm,
  closeTeamForm,
  copiarPassword,
  createUser,
  deleteEvent,
  desativarUtilizador,
  editEvent,
  editProposal,
  editTeam,
  goToCalendar,
  goToDashboard,
  loadAttendanceReport,
  loadTeamsManagement,
  loadUsersList,
  reativarUtilizador,
  rejectTeam,
  removeCoach,
  renderTeamsManagement,
  reporPassword,
  saveEvent,
  saveTeam,
  showAttendance,
  showApproveForm,
  showAttendanceReport,
  showCalendar,
  showCoachesForm,
  showCreateTeamForm,
  showCreateUserForm,
  showEventManagement,
  showProposals,
  showProposeTeamForm,
  showRejectForm,
  showTeamsManagement,
  unarchiveTeam,
  updateAttendance,
})

// ============= INICIALIZAÇÃO =============
// Inicializa a app quando a página carrega
window.addEventListener('DOMContentLoaded', initApp)