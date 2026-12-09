
// Este ficheiro é um módulo ES (tarefa 1.4). As funções chamadas pelos handlers
// inline (onclick, onsubmit, ...) são expostas em window no fim do ficheiro.
import { supabaseClient } from './src/supabase.js'
import { calculatePeriodDates } from './src/relatorio/periodos.js'
import { escapeHtml, jsArg } from './src/ui/escape.js'
import {
  adicionarTreinador, alertasDaEpoca, carregarEquipasEpocaAtual, criarEquipa, editarEquipa, epocaAtual,
  equipasDaEpoca, listarContasTreinador, listarEpocas, listarEscaloes, mudarEstadoEquipa, retirarTreinador,
  treinadoresEpocaAtual,
} from './src/equipas/consultas.js'
import { papelNaEquipa, rotuloEstado } from './src/equipas/estados.js'
import {
  acoesEquipa, epocaAceitaEquipas, equipasVisiveis, hojeLocal, mensagemErroEquipa,
  textoConfirmarArquivar, textoConfirmarDesarquivar, validarEquipa,
} from './src/equipas/gestao.js'
import {
  candidatosTreinador, contarEquipasPorConta, mensagemErroTreinador, podeGerirTreinadores,
  rotuloFalta, rotuloListaTreinadores, textoAvisoDashboard, textoAvisoEquipas, textoConfirmarRetirar,
  textoDepoisDeAdicionar, treinadoresEmFalta,
} from './src/equipas/treinadores.js'
import { atletasDoEvento, descricaoInscricao } from './src/atletas/inscricoes.js'
import {
  PAPEIS_GESTAO, acoesPermitidas, chamarAdminUsers, emailDeUsername, mensagemErroLogin, outroPapel,
  papeisGeriveis,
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
  const pedidoAviso = ++avisoDashboardPedido

  // Carregar equipas
  await loadUserTeams()

  // Adicionar botão de gestão se for super_admin ou coordenador
  if (PAPEIS_GESTAO.includes(await meuPapel())) {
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
  await loadEventDetails(eventId)
}

// Mostrar Presenças
async function showAttendance(eventId) {
  showScreen('attendanceScreen')
  await loadAttendance(eventId)
}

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

    if (userTeams.length === 0) {
      teamsContainer.innerHTML = `<p class="loading">Nenhuma equipa na época ${escapeHtml(epoca.nome)}</p>`
      return
    }

    teamsContainer.innerHTML = userTeams.map(ut => `
      <div class="team-card">
        <h3>${escapeHtml(ut.team.nome)}</h3>
        <span class="team-badge">${escapeHtml(ut.team.escalaoNome)}</span>
        <span class="team-estado ${escapeHtml(ut.team.estado)}">${escapeHtml(rotuloEstado(ut.team.estado))}</span>
        <div class="team-info">
          <div><strong>Papel:</strong> ${escapeHtml(ut.role)}</div>
        </div>
        <button class="btn-select" onclick="showCalendar(${jsArg(ut.team_id)})">Ver Eventos</button>
      </div>
    `).join('')
  } catch (error) {
    console.error('❌ Erro ao carregar equipas:', error.message)
    teamsContainer.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Carregar eventos da equipa
async function loadTeamEvents(teamId) {
  try {
    const eventsContainer = document.getElementById('eventsContainer')
    eventsContainer.innerHTML = '<p class="loading">Carregando eventos...</p>'

    const { data, error } = await supabaseClient
      .from('events')
      .select('id, tipo, data, hora, local, oponente, descricao')
      .eq('team_id', teamId)
      .order('data', { ascending: true })

    if (error) throw error

    if (data.length === 0) {
      eventsContainer.innerHTML = '<p class="loading">Nenhum evento agendado</p>'
      return
    }

    // Formatar e renderizar eventos
    const formatted = data.map(event => {
      const dataObj = new Date(event.data)
      const dataFormatada = dataObj.toLocaleDateString('pt-PT', {
        weekday: 'short',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      })

      const eventId = event.id
      return `
        <div class="event-card" data-event-id="${escapeHtml(eventId)}" style="cursor: pointer;">
          <div class="event-header">
            <span class="event-type ${escapeHtml(event.tipo)}">${event.tipo === 'treino' ? '🏋️ Treino' : '🎯 Jogo'}</span>
            <span class="event-date">${dataFormatada}</span>
          </div>
          <div class="event-details">
            <div><strong>Hora:</strong> ${escapeHtml(event.hora || 'N/A')}</div>
            <div><strong>Local:</strong> ${escapeHtml(event.local || 'N/A')}</div>
            ${event.descricao ? `<div><strong>Descrição:</strong> ${escapeHtml(event.descricao)}</div>` : ''}
          </div>
          ${event.oponente ? `<div class="event-opponent">vs ${escapeHtml(event.oponente)}</div>` : ''}
        </div>
      `
    }).join('')

    eventsContainer.innerHTML = formatted

    // Adicionar event listeners aos cards
    document.querySelectorAll('.event-card').forEach(card => {
      card.addEventListener('click', function() {
        const eventId = this.getAttribute('data-event-id')
        if (eventId) {
          showEventDetails(eventId)
        }
      })
    })
  } catch (error) {
    console.error('❌ Erro ao carregar eventos:', error.message)
    document.getElementById('eventsContainer').innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Carregar detalhes do evento
async function loadEventDetails(eventId) {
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
      <h2>${event.tipo === 'treino' ? 'Treino' : 'Jogo'}</h2>

      <div class="detail-section">
        <div class="detail-row">
          <label>Data</label>
          <value>${dataFormatada}</value>
        </div>
        <div class="detail-row">
          <label>Hora</label>
          <value>${escapeHtml(event.hora || 'N/A')}</value>
        </div>
        <div class="detail-row">
          <label>Local</label>
          <value>${escapeHtml(event.local || 'N/A')}</value>
        </div>
      </div>
    `

    if (event.oponente) {
      html += `
        <div class="detail-section">
          <div class="detail-row">
            <label>Adversário</label>
            <value>${escapeHtml(event.oponente)}</value>
          </div>
        </div>
      `
    }

    if (event.descricao) {
      html += `
        <div class="detail-section">
          <label>Descrição</label>
          <p style="margin-top: 10px; color: var(--text-light);">${escapeHtml(event.descricao)}</p>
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
                <div class="set-label">${escapeHtml(event.oponente || 'Adversário')}</div>
                <div class="set-value">${escapeHtml(event.sets_oponente)}</div>
              </div>
            </div>
          </div>
        </div>
      `
    }

    html += `
      <div style="display: flex; gap: 10px; margin-top: 30px;">
        <button class="btn-primary" style="flex: 1;" onclick="showAttendance(${jsArg(event.id)})">📋 Ver Presenças</button>
        <button class="btn-primary" style="flex: 1; background: var(--primary-dark);" onclick="goToCalendar()">← Voltar</button>
      </div>
    `

    container.innerHTML = html
  } catch (error) {
    console.error('❌ Erro ao carregar detalhes:', error.message)
    document.getElementById('eventDetailsContainer').innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
  }
}

// Carregar presenças de um evento
async function loadAttendance(eventId) {
  try {
    const container = document.getElementById('attendanceContainer')
    container.innerHTML = '<p class="loading">Carregando presenças...</p>'

    // Get event details to show team members
    const { data: eventData, error: eventError } = await supabaseClient
      .from('events')
      .select('id, team_id, data, tipo, oponente')
      .eq('id', eventId)
      .single()

    if (eventError) throw eventError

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
        ${new Date(eventData.data).toLocaleDateString('pt-PT')} ${eventData.oponente ? `vs ${escapeHtml(eventData.oponente)}` : ''}
      </p>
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
                <div class="position">${escapeHtml(descricaoInscricao(athlete))}</div>
              </div>
              <div class="attendance-status">
                <button class="status-btn ${attendance.status === 'confirmado' ? 'active present' : ''}"
                  onclick="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'confirmado', null)">
                  ✅ Presente
                </button>
                <button class="status-btn ${attendance.status === 'ausente' ? 'active absent' : ''}"
                  onclick="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'ausente', null)">
                  ❌ Falta
                </button>
                <button class="status-btn ${attendance.status === 'justificado' ? 'active justified' : ''}"
                  onclick="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'justificado', null)">
                  📝 Justif.
                </button>
              </div>
              ${attendance.status === 'justificado' ? `
                <select onchange="updateAttendance(${jsArg(eventId)}, ${jsArg(athlete.id)}, 'justificado', this.value)"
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

    const botoes = (user) => {
      const a = acoesPermitidas(eu, user)
      const username = usernameDe(user.email)
      const lista = []
      // As equipas que cada conta treina mudam-se no ecrã "Equipas" (3.2);
      // aqui a coluna "Equipas" é só de leitura.
      if (a.papel) {
        const novo = outroPapel(user.role)
        lista.push(`<button class="btn-edit" onclick="alterarPapel(${jsArg(user.id)}, ${jsArg(username)}, ${jsArg(novo)})">Passar a ${novo}</button>`)
      }
      if (a.repor) {
        lista.push(`<button class="btn-edit" onclick="reporPassword(${jsArg(user.id)}, ${jsArg(username)})">Repor password</button>`)
      }
      if (a.desativar) {
        lista.push(`<button class="btn-delete" onclick="desativarUtilizador(${jsArg(user.id)}, ${jsArg(username)})">Desativar</button>`)
      }
      if (a.reativar) {
        lista.push(`<button class="btn-edit" onclick="reativarUtilizador(${jsArg(user.id)}, ${jsArg(username)})">Reativar</button>`)
      }
      return lista.join('') || '-'
    }

    const html = `
      ${aviso ? `<p class="success gestao-aviso">${escapeHtml(aviso)}</p>` : ''}
      <table>
        <thead>
          <tr>
            <th>Username</th>
            <th>Nome</th>
            <th>Papel</th>
            <th>Estado</th>
            <th>Equipas</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody>
          ${users.map(user => `
            <tr class="${user.ativo ? '' : 'conta-inativa'}" data-user-id="${escapeHtml(user.id)}">
              <td data-label="Username"><strong>${escapeHtml(user.email)}</strong></td>
              <td data-label="Nome">${escapeHtml(user.nome || '-')}</td>
              <td data-label="Papel">
                <span class="role-badge ${escapeHtml(user.role)}">${ROTULO_PAPEL[user.role] || escapeHtml(user.role)}</span>
              </td>
              <td data-label="Estado">
                <span class="estado-conta ${user.ativo ? 'ativa' : 'inativa'}">${user.ativo ? 'Ativo' : 'Inativo'}</span>
              </td>
              <td data-label="Equipas">${escapeHtml((userTeamsMap[user.id] || []).join(', ') || '-')}</td>
              <td data-label="Ações">
                <div class="user-actions">${botoes(user)}</div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `

    container.innerHTML = html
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
  editarId: null,
  treinadoresId: null, // equipa aberta na janela "Treinadores" (3.2)
  contas: [], // contas que podem treinar, lidas ao abrir a janela
  pedido: 0, // descarta respostas de uma época que entretanto deixou de estar escolhida
}

async function showTeamsManagement() {
  if (!PAPEIS_GESTAO.includes(await meuPapel())) {
    await showDashboard()
    return
  }
  showScreen('teamsManagementScreen')
  closeTeamForm()
  closeCoachesForm()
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
    select.value = (epocas.find(e => e.atual) ?? epocas[0])?.id ?? ''

    document.getElementById('teamFormEscalao').innerHTML =
      '<option value="">Escolhe o escalão</option>' +
      escaloes.map(e => `<option value="${escapeHtml(e.codigo)}">${escapeHtml(e.nome)}</option>`).join('')
  } catch (error) {
    console.error('❌ Erro ao carregar épocas e escalões:', error.message)
    container.innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
    return
  }
  await loadTeamsManagement()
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
    container.innerHTML = '<p class="loading">Não há épocas definidas</p>'
    return
  }

  container.innerHTML = '<p class="loading">Carregando equipas...</p>'
  try {
    const [equipas, alertas] = await Promise.all([
      equipasDaEpoca(supabaseClient, epoca.id),
      alertasDaEpoca(supabaseClient, epoca.id),
    ])
    if (pedido !== gestaoEquipas.pedido) return
    gestaoEquipas.equipas = equipas
    gestaoEquipas.alertas = alertas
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

  const botao = (acao, e) => ({
    editar: `<button class="btn-edit" onclick="editTeam(${jsArg(e.id)})">Editar</button>`,
    treinadores: `<button class="btn-edit" onclick="showCoachesForm(${jsArg(e.id)})">Treinadores</button>`,
    arquivar: `<button class="btn-delete" onclick="archiveTeam(${jsArg(e.id)})">Arquivar</button>`,
    desarquivar: `<button class="btn-edit" onclick="unarchiveTeam(${jsArg(e.id)})">Desarquivar</button>`,
  })[acao]

  let html = typeof aviso === 'string' && aviso
    ? `<p class="success gestao-aviso">${escapeHtml(aviso)}</p>`
    : ''

  // Equipas ativas com menos de 2 treinadores (teams_alertas, A1)
  const avisoTreinadores = textoAvisoEquipas(gestaoEquipas.alertas)
  if (avisoTreinadores) {
    html += `<p class="aviso-treinadores" id="equipasAvisoTreinadores">${escapeHtml(avisoTreinadores)}</p>`
  }

  if (lista.length === 0) {
    html += `<p class="loading">${todas.length === 0
      ? 'Nenhuma equipa nesta época'
      : 'Só há equipas arquivadas nesta época'}</p>`
  } else {
    html += '<div class="teams-grid">' + lista.map(e => `
      <div class="team-card equipa-gestao${e.estado === 'arquivada' ? ' arquivada' : ''}" data-team-id="${escapeHtml(e.id)}">
        <h3>${escapeHtml(e.nome)}</h3>
        <span class="team-badge">${escapeHtml(e.escalaoNome)}</span>
        <span class="team-estado ${escapeHtml(e.estado)}">${escapeHtml(rotuloEstado(e.estado))}</span>
        <div class="team-info">
          <div class="equipa-treinadores">${escapeHtml(rotuloListaTreinadores(e.treinadores))}</div>
          ${rotuloFalta(treinadoresEmFalta(e.estado, e.nTreinadores))
            ? `<div class="equipa-falta">${escapeHtml(rotuloFalta(treinadoresEmFalta(e.estado, e.nTreinadores)))}</div>`
            : ''}
          ${e.descricao ? `<div class="equipa-descricao">${escapeHtml(e.descricao)}</div>` : ''}
        </div>
        <div class="event-actions">${acoesEquipa(e.estado).map(a => botao(a, e)).join('')}</div>
      </div>
    `).join('') + '</div>'
  }

  if (!mostrarArquivadas && nArquivadas > 0) {
    html += `<p class="form-nota">${nArquivadas === 1
      ? '1 equipa arquivada escondida.'
      : `${nArquivadas} equipas arquivadas escondidas.`}</p>`
  }
  container.innerHTML = html
}

function abrirFormEquipa(titulo, equipa) {
  const epoca = gestaoEquipas.epocas.find(e => e.id === document.getElementById('equipasEpoca').value)
  document.getElementById('teamFormTitle').textContent = titulo
  document.getElementById('teamFormEpoca').textContent = epoca ? `Época ${epoca.nome}` : ''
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
  gestaoEquipas.editarId = null
  abrirFormEquipa('Nova Equipa', null)
}

function editTeam(teamId) {
  const equipa = gestaoEquipas.equipas.find(e => e.id === teamId)
  if (!equipa) return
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

// Aviso no dashboard do coordenador e do super_admin: equipas ativas da época
// atual com menos de 2 treinadores, com ligação para o ecrã Equipas.
// pedido: descarta a resposta se o dashboard entretanto voltou a ser mostrado
// (ex.: logout e login de outra conta no mesmo separador).
let avisoDashboardPedido = 0
async function loadDashboardAviso(pedido) {
  const caixa = document.getElementById('dashboardAviso')
  try {
    const epoca = await epocaAtual(supabaseClient)
    const alertas = epoca ? await alertasDaEpoca(supabaseClient, epoca.id) : []
    const texto = textoAvisoDashboard(alertas.length)
    if (!texto || pedido !== avisoDashboardPedido) return
    document.getElementById('dashboardAvisoTexto').textContent = texto
    caixa.style.display = ''
  } catch (error) {
    // O aviso é acessório: um erro aqui não impede o dashboard
    console.warn('Aviso de treinadores indisponível:', error.message)
  }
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

    // Buscar dados de assiduidade
    const { data, error } = await supabaseClient
      .from('attendances')
      .select(`
        id,
        athlete_id,
        event_id,
        status,
        justification_id,
        athletes:athlete_id (id, nome),
        events:event_id (id, data, tipo, team_id),
        justifications:justification_id (id, tipo, descricao)
      `)
      .eq('events.team_id', teamId)
      .gte('events.data', dates.start)
      .lte('events.data', dates.end)

    if (error) throw error

    reportData.attendances = data || []

    // Calcular estatísticas e renderizar
    calculateStats()
    renderChart()
    renderTable()

  } catch (error) {
    console.error('❌ Erro ao carregar assiduidade:', error)
    alert(`Erro: ${error.message}`)
  }
}

// Calcular estatísticas
function calculateStats() {
  try {
    if (!reportData.attendances || reportData.attendances.length === 0) {
      document.getElementById('kpiAverage').textContent = '0'
      document.getElementById('kpiPresent').textContent = '0'
      document.getElementById('kpiAbsent').textContent = '0'
      document.getElementById('kpiJustified').textContent = '0'
      return
    }

    const present = reportData.attendances.filter(a => a.status === 'confirmado').length
    const absent = reportData.attendances.filter(a => a.status === 'falta').length
    const justified = reportData.attendances.filter(a => a.status === 'justificado').length
    const total = reportData.attendances.length
    const average = total > 0 ? Math.round((present / total) * 100) : 0


    document.getElementById('kpiAverage').textContent = average
    document.getElementById('kpiPresent').textContent = present
    document.getElementById('kpiAbsent').textContent = absent
    document.getElementById('kpiJustified').textContent = justified

  } catch (error) {
    console.error('Erro ao calcular stats:', error)
  }
}

// Renderizar gráfico de barras
function renderChart() {
  try {
    if (!reportData.attendances || reportData.attendances.length === 0) {
      document.getElementById('chartContainer').innerHTML = '<p class="loading">Sem dados para este período</p>'
      return
    }

    // Agrupar por jogador
    const playerStats = {}

    reportData.attendances.forEach(att => {
      const athleteName = att.athletes?.nome || 'Desconhecido'

      if (!playerStats[athleteName]) {
        playerStats[athleteName] = { present: 0, absent: 0, justified: 0, total: 0 }
      }

      if (att.status === 'confirmado') playerStats[athleteName].present++
      else if (att.status === 'falta') playerStats[athleteName].absent++
      else if (att.status === 'justificado') playerStats[athleteName].justified++

      playerStats[athleteName].total++
    })

    // Ordenar por percentagem (decrescente)
    const sorted = Object.entries(playerStats)
      .map(([name, stats]) => ({
        name,
        percentage: Math.round((stats.present / stats.total) * 100),
        ...stats
      }))
      .sort((a, b) => b.percentage - a.percentage)


    // Renderizar barras
    let html = '<div class="chart-bars-wrapper">'
    sorted.forEach((athlete, index) => {
      const fillClass = athlete.percentage >= 80 ? 'high' : athlete.percentage >= 60 ? 'medium' : 'low'
      const delay = index * 50 // Animação em cascata

      html += `
        <div class="chart-bar" style="animation-delay: ${delay}ms;">
          <div class="chart-bar-label">
            <span class="player-name">${escapeHtml(athlete.name)}</span>
            <span class="player-stats">${athlete.present}✅ ${athlete.absent}❌ ${athlete.justified}📝</span>
          </div>
          <div class="chart-bar-container">
            <div class="chart-bar-fill ${fillClass}" style="width: ${athlete.percentage}%; animation-delay: ${delay}ms;">
              <span class="chart-bar-value">${athlete.percentage}%</span>
            </div>
          </div>
        </div>
      `
    })
    html += '</div>'

    document.getElementById('chartContainer').innerHTML = html || '<p class="loading">Sem dados</p>'

  } catch (error) {
    console.error('Erro ao renderizar gráfico:', error)
  }
}

// Renderizar tabela
function renderTable() {
  try {
    if (!reportData.attendances || reportData.attendances.length === 0) {
      document.getElementById('attendanceTableContainer').innerHTML = '<p class="loading">Sem dados para este período</p>'
      return
    }

    // Agrupar por atleta
    const playerStats = {}

    reportData.attendances.forEach(att => {
      const athleteName = att.athletes?.nome || 'Desconhecido'

      if (!playerStats[athleteName]) {
        playerStats[athleteName] = { present: 0, absent: 0, justified: 0, total: 0, lastEvent: null }
      }

      if (att.status === 'confirmado') playerStats[athleteName].present++
      else if (att.status === 'falta') playerStats[athleteName].absent++
      else if (att.status === 'justificado') playerStats[athleteName].justified++

      playerStats[athleteName].total++
      if (!playerStats[athleteName].lastEvent) {
        playerStats[athleteName].lastEvent = att.events?.tipo || 'N/A'
      }
    })

    // Converter para array e ordenar
    const sorted = Object.entries(playerStats)
      .map(([name, stats]) => ({
        name,
        percentage: Math.round((stats.present / stats.total) * 100),
        ...stats
      }))
      .sort((a, b) => b.percentage - a.percentage)

    // Renderizar tabela
    let html = `
      <table>
        <thead>
          <tr>
            <th>Jogador</th>
            <th>Assiduidade</th>
            <th>Presenças</th>
            <th>Faltas</th>
            <th>Justificadas</th>
            <th>Último Evento</th>
          </tr>
        </thead>
        <tbody>
    `

    sorted.forEach(athlete => {
      html += `
        <tr>
          <td data-label="Jogador">${escapeHtml(athlete.name)}</td>
          <td data-label="Assiduidade"><span class="attendance-percentage">${athlete.percentage}%</span></td>
          <td data-label="Presenças"><span class="attendance-status-badge present">✅ ${athlete.present}</span></td>
          <td data-label="Faltas"><span class="attendance-status-badge absent">❌ ${athlete.absent}</span></td>
          <td data-label="Justificadas"><span class="attendance-status-badge justified">📝 ${athlete.justified}</span></td>
          <td data-label="Último Evento">${escapeHtml(athlete.lastEvent)}</td>
        </tr>
      `
    })

    html += `
        </tbody>
      </table>
    `

    document.getElementById('attendanceTableContainer').innerHTML = html

  } catch (error) {
    console.error('Erro ao renderizar tabela:', error)
  }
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
  addCoach,
  alterarPapel,
  archiveTeam,
  closeCoachesForm,
  closeTeamForm,
  copiarPassword,
  createUser,
  deleteEvent,
  desativarUtilizador,
  editEvent,
  editTeam,
  goToCalendar,
  goToDashboard,
  loadAttendanceReport,
  loadTeamsManagement,
  loadUsersList,
  reativarUtilizador,
  removeCoach,
  renderTeamsManagement,
  reporPassword,
  saveEvent,
  saveTeam,
  showAttendance,
  showAttendanceReport,
  showCalendar,
  showCoachesForm,
  showCreateTeamForm,
  showCreateUserForm,
  showEventManagement,
  showTeamsManagement,
  unarchiveTeam,
  updateAttendance,
})

// ============= INICIALIZAÇÃO =============
// Inicializa a app quando a página carrega
window.addEventListener('DOMContentLoaded', initApp)