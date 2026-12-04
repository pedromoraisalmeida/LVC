console.log("✅ Lousã Volei App iniciada");

// Este ficheiro é um módulo ES (tarefa 1.4). As funções chamadas pelos handlers
// inline (onclick, onsubmit, ...) são expostas em window no fim do ficheiro.
import { supabaseClient } from './src/supabase.js'
import { calculatePeriodDates } from './src/relatorio/periodos.js'
import { escapeHtml, jsArg } from './src/ui/escape.js'

// Estado da app
let isSignUp = false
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

// Alternar entre Login e Signup
window.toggleAuthMode = function(e) {
  e.preventDefault()
  isSignUp = !isSignUp

  const authBtn = document.getElementById('authBtn')
  const toggleText = document.getElementById('toggleText')
  const usernameInput = document.getElementById('username')

  if (isSignUp) {
    authBtn.textContent = 'Criar Conta'
    usernameInput.placeholder = 'escolhe um username'
    toggleText.innerHTML = 'Já tens conta? <a href="#" onclick="toggleAuthMode(event)">Entrar</a>'
  } else {
    authBtn.textContent = 'Entrar'
    usernameInput.placeholder = 'seu username'
    toggleText.innerHTML = 'Não tens conta? <a href="#" onclick="toggleAuthMode(event)">Criar nova</a>'
  }
}

// Gerir autenticação (login ou signup)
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
    if (isSignUp) {
      // Signup - converter username para email válido
      const email = `${username}@LVC.local`

      const { data, error } = await supabaseClient.auth.signUp({
        email,
        password
      })

      if (error) throw error

      successDiv.textContent = '✅ Conta criada! Agora faz login.'
      successDiv.style.display = 'block'
      isSignUp = false
      document.getElementById('authForm').reset()

      setTimeout(() => {
        toggleAuthMode({ preventDefault: () => {} })
      }, 2000)
    } else {
      // Login - converter username para email válido
      const email = `${username}@LVC.local`

      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password
      })

      if (error) throw error

      currentUser = data.user
      successDiv.textContent = '✅ Login realizado com sucesso!'
      successDiv.style.display = 'block'

      setTimeout(() => {
        showDashboard()
      }, 1000)
    }
  } catch (error) {
    errorDiv.textContent = `❌ Erro: ${error.message}`
    errorDiv.style.display = 'block'
    console.error("Auth error:", error)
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
  isSignUp = false
  const authForm = document.getElementById('authForm')
  if (authForm) authForm.reset()
  const authBtn = document.getElementById('authBtn')
  if (authBtn) authBtn.textContent = 'Entrar'
}

// ============= NAVEGAÇÃO =============

// Mostrar Dashboard
async function showDashboard() {
  showScreen('dashboardScreen')

  if (currentUser) {
    document.getElementById('userEmail').textContent = currentUser.email
  }

  // O botão de gestão pode ter ficado de uma sessão anterior no mesmo separador
  // (o logout não recarrega a página): tira-se já e só volta se for super_admin.
  document.getElementById('managementBtn')?.remove()

  // Carregar equipas
  await loadUserTeams()

  // Adicionar botão de gestão se for super_admin
  if (await isSuperAdmin()) {
    const header = document.querySelector('#dashboardScreen .header')
    if (!document.getElementById('managementBtn')) {
      const btn = document.createElement('button')
      btn.id = 'managementBtn'
      btn.className = 'btn-primary'
      btn.textContent = '⚙️ Gestão'
      btn.style.margin = '0'
      btn.onclick = () => showManagement()
      header.appendChild(btn)
    }
  }
}

// Mostrar Calendário
async function showCalendar(teamId) {
  showScreen('calendarScreen')
  selectedTeam = teamId
  const team = userTeams.find(t => t.team_id === teamId)
  if (team) {
    document.getElementById('teamName').textContent = team.team.name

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

// Carregar equipas do utilizador
async function loadUserTeams() {
  try {
    const teamsContainer = document.getElementById('teamsContainer')
    teamsContainer.innerHTML = '<p class="loading">Carregando equipas...</p>'

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser()
    if (authError || !user) throw new Error('Utilizador não autenticado')

    // Query 1: Get user_teams associations
    const { data: userTeamsData, error: userTeamsError } = await supabaseClient
      .from('user_teams')
      .select('team_id, role')
      .eq('user_id', user.id)

    if (userTeamsError) throw userTeamsError

    if (userTeamsData.length === 0) {
      teamsContainer.innerHTML = '<p class="loading">Nenhuma equipa associada</p>'
      return
    }

    // Query 2: Get team details
    const teamIds = userTeamsData.map(ut => ut.team_id)
    const { data: teamsData, error: teamsError } = await supabaseClient
      .from('teams')
      .select('id, name, escalao, descricao, ativo')
      .in('id', teamIds)

    if (teamsError) throw teamsError

    // Combinar dados
    userTeams = userTeamsData.map(ut => ({
      team_id: ut.team_id,
      role: ut.role,
      team: teamsData.find(t => t.id === ut.team_id)
    }))

    // Render teams
    teamsContainer.innerHTML = userTeams.map(ut => `
      <div class="team-card">
        <h3>${escapeHtml(ut.team.name)}</h3>
        <span class="team-badge">${escapeHtml(ut.team.escalao)}</span>
        <div class="team-info">
          <div><strong>Papel:</strong> ${escapeHtml(ut.role)}</div>
          <div><strong>Status:</strong> ${ut.team.ativo ? '✅ Ativo' : '❌ Inativo'}</div>
        </div>
        <button class="btn-select" onclick="showCalendar(${jsArg(ut.team_id)})">Ver Eventos</button>
      </div>
    `).join('')
  } catch (error) {
    console.error('❌ Erro ao carregar equipas:', error.message)
    document.getElementById('teamsContainer').innerHTML = `<p class="loading">❌ Erro: ${escapeHtml(error.message)}</p>`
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

// Função global para testar Supabase
window.testConnection = function() {
  if (supabaseUrl && supabaseKey) {
    alert("✅ Supabase configurado com sucesso!")
  } else {
    alert("❌ Variáveis Supabase não encontradas.")
  }
}

// ============= GRUPO 1: TEAMS API (TESTES) =============

// Testar getMyTeams (2 queries separadas)
window.testGetMyTeams = async function() {
  try {
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser()

    if (authError || !user) {
      alert("❌ Utilizador não autenticado. Faz login primeiro.")
      return
    }

    // Query 1: Get user_teams associations
    const { data: userTeamsData, error: userTeamsError } = await supabaseClient
      .from('user_teams')
      .select('team_id, role')
      .eq('user_id', user.id)

    if (userTeamsError) throw userTeamsError

    // Query 2: Get team details for each team_id
    if (userTeamsData.length === 0) {
      console.log("✅ Minhas equipas:", [])
      alert("✅ Nenhuma equipa associada")
      return
    }

    const teamIds = userTeamsData.map(ut => ut.team_id)
    const { data: teamsData, error: teamsError } = await supabaseClient
      .from('teams')
      .select('id, name, escalao, descricao, ativo')
      .in('id', teamIds)

    if (teamsError) throw teamsError

    // Combinar dados
    const myTeams = userTeamsData.map(ut => ({
      team_id: ut.team_id,
      role: ut.role,
      team: teamsData.find(t => t.id === ut.team_id)
    }))

    console.log("✅ Minhas equipas:", myTeams)
    alert(`✅ Encontradas ${myTeams.length} equipa(s)!`)
  } catch (error) {
    console.error("❌ Erro:", error.message)
    alert(`❌ Erro: ${error.message}`)
  }
}

// Testar getTeamInfo (simplificado - sem .single())
window.testGetTeamInfo = async function() {
  const teamId = prompt("Introduz o UUID da equipa (ou leave empty para usar UUID exemplo):")
  const id = teamId || '2287a93d-ccd0-4af6-85ea-89bd0e20f658'

  try {
    // Query 1: Get team info
    const { data: teamData, error: teamError } = await supabaseClient
      .from('teams')
      .select('id, name, escalao, descricao, ativo, criado_em')
      .eq('id', id)

    if (teamError) throw teamError
    if (!teamData || teamData.length === 0) throw new Error('Equipa não encontrada')

    const team = teamData[0]

    // Query 2: Get team members
    const { data: membersData, error: membersError } = await supabaseClient
      .from('user_teams')
      .select(`
        user_id,
        role,
        users (
          id,
          email,
          nome,
          numero,
          posicao
        )
      `)
      .eq('team_id', id)

    if (membersError) throw membersError

    console.log("✅ Info da equipa:", team)
    console.log("✅ Membros:", membersData)
    alert(`✅ Equipa "${team.name}" (${team.escalao}) - ${membersData.length} membros`)
  } catch (error) {
    console.error("❌ Erro:", error.message)
    alert(`❌ Erro: ${error.message}`)
  }
}

// ============= EVENTOS API (TESTES) =============

// Função global para testar Events API
window.testEventsAPI = async function() {
  const teamUUID = prompt("Introduz o UUID da equipa (ou leave empty para usar UUID exemplo):")
  const id = teamUUID || '2287a93d-ccd0-4af6-85ea-89bd0e20f658'

  try {
    const { data, error } = await supabaseClient
      .from('events')
      .select('id, tipo, data, hora, local, oponente, descricao')
      .eq('team_id', id)
      .order('data', { ascending: true })

    if (error) throw error

    console.log("✅ Events carregados:", data)
    alert(`✅ API funcionando! ${data.length} evento(s) encontrado(s).`)
  } catch (error) {
    console.error("❌ Erro:", error.message)
    alert(`❌ Erro: ${error.message}`)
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
      .select('id, data, tipo, oponente')
      .eq('id', eventId)
      .single()

    if (eventError) throw eventError

    // Get athletes from the team
    const { data: athletesData, error: athletesError } = await supabaseClient
      .from('athletes')
      .select('id, nome, numero, posicao')
      .eq('team_id', selectedTeam)
      .order('numero')

    if (athletesError) throw athletesError

    // Get attendances for this event
    const { data: attendanceData, error: attendanceError } = await supabaseClient
      .from('attendances')
      .select('athlete_id, status, justification_id')
      .eq('event_id', eventId)

    if (attendanceError) throw attendanceError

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
                <div class="position">${escapeHtml(athlete.posicao || 'N/A')} #${escapeHtml(athlete.numero || '-')}</div>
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

// ============= GESTÃO DE UTILIZADORES (Super Admin) =============

// users.role do utilizador atual (o RLS deixa qualquer autenticado ler users).
async function isSuperAdmin() {
  if (!currentUser) return false
  const { data } = await supabaseClient
    .from('users')
    .select('role')
    .eq('id', currentUser.id)
    .single()
  return data?.role === 'super_admin'
}

// Mostrar screen de gestão
async function showManagement() {
  // Só para super_admin. É uma proteção da interface: quem impede as alterações
  // é o RLS (docs/esquema-atual.md).
  if (!(await isSuperAdmin())) {
    await showDashboard()
    return
  }
  showScreen('managementScreen')
  await loadUsersList()
}

// Carregar lista de utilizadores
async function loadUsersList() {
  try {
    const container = document.getElementById('usersListContainer')
    container.innerHTML = '<p class="loading">Carregando utilizadores...</p>'

    const { data: users, error: usersError } = await supabaseClient
      .from('users')
      .select('id, email, role, nome')
      .order('email', { ascending: true })

    if (usersError) throw usersError

    // Carregar equipas de cada utilizador
    const { data: teamData, error: teamError } = await supabaseClient
      .from('user_teams')
      .select('user_id, team_id, role, teams(name)')

    if (teamError) throw teamError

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
      // Verificar se teams existe antes de ler name
      if (ut.teams && ut.teams.name) {
        userTeamsMap[ut.user_id].push(ut.teams.name)
      }
    })

    const html = `
      <table>
        <thead>
          <tr>
            <th>Username</th>
            <th>Nome</th>
            <th>Papel</th>
            <th>Equipas</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody>
          ${users.map(user => `
            <tr>
              <td><strong>${escapeHtml(user.email)}</strong></td>
              <td>${escapeHtml(user.nome || '-')}</td>
              <td>
                <span class="role-badge ${escapeHtml(user.role)}">
                  ${user.role === 'super_admin' ? '👑 Super Admin' :
                    user.role === 'coordenador' ? '📊 Coordenador' :
                    user.role === 'treinador' ? '🏋️ Treinador' :
                    user.role === 'jogador' ? '⚽ Jogador' : escapeHtml(user.role)}
                </span>
              </td>
              <td>${escapeHtml((userTeamsMap[user.id] || []).join(', ') || '-')}</td>
              <td>
                <div class="user-actions">
                  <button class="btn-edit" onclick="editUserTeams(${jsArg(user.id)}, ${jsArg(user.email)})">Equipas</button>
                  <button class="btn-edit" onclick="editUser(${jsArg(user.id)})">Papel</button>
                  <button class="btn-delete" onclick="deleteUser(${jsArg(user.id)})">Remover</button>
                </div>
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

// Mostrar form de criar novo utilizador
function showCreateUserForm() {
  const container = document.getElementById('usersListContainer')

  const html = `
    <div class="create-user-form">
      <h2>Criar Novo Utilizador</h2>
      <form onsubmit="createUser(event)">
        <div class="form-group">
          <label>Username</label>
          <input type="text" id="newUsername" required placeholder="username">
        </div>

        <div class="form-group">
          <label>Nome</label>
          <input type="text" id="newName" placeholder="Nome completo">
        </div>

        <div class="form-group">
          <label>Password</label>
          <input type="password" id="newPassword" required placeholder="••••••••">
        </div>

        <div class="form-group">
          <label>Papel</label>
          <select id="newRole" required>
            <option value="">Seleciona um papel</option>
            <option value="jogador">⚽ Jogador</option>
            <option value="treinador">🏋️ Treinador</option>
            <option value="coordenador">📊 Coordenador</option>
          </select>
        </div>

        <button type="submit" class="btn-primary" style="width: 100%;">Criar Utilizador</button>
        <button type="button" class="btn-primary" style="width: 100%; background: var(--text-light); margin-top: 10px;" onclick="loadUsersList()">Cancelar</button>
      </form>
    </div>
  `

  container.innerHTML = html
}

// Criar novo utilizador
async function createUser(event) {
  event.preventDefault()

  const username = document.getElementById('newUsername').value
  const password = document.getElementById('newPassword').value
  const nome = document.getElementById('newName').value
  const role = document.getElementById('newRole').value

  if (!username || !password || !role) {
    alert('Preenche todos os campos obrigatórios')
    return
  }

  try {
    const email = `${username}@LVC.local`

    // Criar em auth.users
    const { data: authData, error: authError } = await supabaseClient.auth.admin.createUser({
      email,
      password,
      email_confirmed: true
    })

    if (authError) throw authError

    // Criar em users
    const { error: userError } = await supabaseClient
      .from('users')
      .insert([{
        id: authData.user.id,
        email,
        role,
        nome: nome || username
      }])

    if (userError) throw userError

    alert('✅ Utilizador criado com sucesso!')
    await loadUsersList()
  } catch (error) {
    console.error('❌ Erro:', error.message)
    alert(`Erro: ${error.message}`)
  }
}

// Editar utilizador (por enquanto apenas role)
async function editUser(userId) {
  const newRole = prompt('Novo papel (jogador/treinador/coordenador/super_admin):')
  if (!newRole) return

  try {
    const { error } = await supabaseClient
      .from('users')
      .update({ role: newRole })
      .eq('id', userId)

    if (error) throw error

    alert('✅ Utilizador atualizado!')
    await loadUsersList()
  } catch (error) {
    console.error('❌ Erro:', error.message)
    alert(`Erro: ${error.message}`)
  }
}

// Remover utilizador
async function deleteUser(userId) {
  if (!confirm('Tens a certeza que queres remover este utilizador?')) return

  try {
    const { error } = await supabaseClient
      .from('users')
      .delete()
      .eq('id', userId)

    if (error) throw error

    alert('✅ Utilizador removido!')
    await loadUsersList()
  } catch (error) {
    console.error('❌ Erro:', error.message)
    alert(`Erro: ${error.message}`)
  }
}

// Editar equipas do utilizador
async function editUserTeams(userId, userEmail) {
  try {
    const container = document.getElementById('usersListContainer')

    // Carregar todas as equipas. Passa pelo RLS: o super_admin vê todas graças à
    // política teams_super_admin_select (ver docs/esquema-atual.md).
    const { data: teams, error: teamsError } = await supabaseClient
      .from('teams')
      .select('id, name')
      .order('name', { ascending: true })

    if (teamsError) {
      console.error('Erro ao carregar equipas:', teamsError)
      throw teamsError
    }

    console.log('Equipas carregadas:', teams)

    // Carregar equipas do utilizador
    const { data: userTeams, error: userTeamsError } = await supabaseClient
      .from('user_teams')
      .select('team_id, role')
      .eq('user_id', userId)

    if (userTeamsError) {
      console.error('Erro ao carregar user_teams:', userTeamsError)
      throw userTeamsError
    }

    const userTeamsMap = {}
    userTeams.forEach(ut => {
      userTeamsMap[ut.team_id] = ut.role
    })

    if (!teams || teams.length === 0) {
      alert('Nenhuma equipa disponível. Cria uma equipa primeiro!')
      return
    }

    const html = `
      <div class="create-user-form">
        <h2>Associar Equipas - ${escapeHtml(userEmail)}</h2>
        <form onsubmit="saveUserTeams(event, ${jsArg(userId)})">
          <div id="teamsCheckboxes">
            ${teams.map(team => `
              <div style="margin-bottom: 15px; padding: 12px; background: var(--light-gray); border-radius: 6px;">
                <div style="display: flex; align-items: center; margin-bottom: 8px;">
                  <input type="checkbox" id="team_${escapeHtml(team.id)}" name="team_${escapeHtml(team.id)}" value="${escapeHtml(team.id)}"
                    ${userTeamsMap[team.id] ? 'checked' : ''}
                    style="margin-right: 10px; cursor: pointer;">
                  <label for="team_${escapeHtml(team.id)}" style="cursor: pointer; font-weight: 600;">
                    ${escapeHtml(team.name)}
                  </label>
                </div>
                <select name="role_${escapeHtml(team.id)}" style="width: 100%; padding: 6px; border-radius: 4px; border: 1px solid var(--border-color);">
                  <option value="jogador" ${userTeamsMap[team.id] === 'jogador' || !userTeamsMap[team.id] ? 'selected' : ''}>⚽ Jogador</option>
                  <option value="treinador" ${userTeamsMap[team.id] === 'treinador' ? 'selected' : ''}>🏋️ Treinador</option>
                  <option value="coordenador" ${userTeamsMap[team.id] === 'coordenador' ? 'selected' : ''}>📊 Coordenador</option>
                </select>
              </div>
            `).join('')}
          </div>

          <button type="submit" class="btn-primary" style="width: 100%;">Guardar Equipas</button>
          <button type="button" class="btn-primary" style="width: 100%; background: var(--text-light); margin-top: 10px;" onclick="loadUsersList()">Cancelar</button>
        </form>
      </div>
    `

    container.innerHTML = html
  } catch (error) {
    console.error('❌ Erro:', error.message)
    alert(`Erro: ${error.message}`)
  }
}

// Guardar equipas do utilizador
async function saveUserTeams(event, userId) {
  event.preventDefault()

  try {
    const form = event.target
    const selectedTeams = Array.from(form.querySelectorAll('input[type="checkbox"]:checked'))
      .map(cb => cb.value)

    console.log('Utilizador ID:', userId)
    console.log('Equipas selecionadas:', selectedTeams)

    // Remover associações antigas
    const { error: deleteError } = await supabaseClient
      .from('user_teams')
      .delete()
      .eq('user_id', userId)

    if (deleteError) {
      console.error('Erro ao deletar:', deleteError)
      throw deleteError
    }

    console.log('Associações antigas removidas')

    // Adicionar novas associações com os papéis selecionados
    if (selectedTeams.length > 0) {
      const newAssociations = selectedTeams.map(teamId => {
        const roleSelect = form.querySelector(`select[name="role_${teamId}"]`)
        const role = roleSelect ? roleSelect.value : 'jogador'

        console.log(`Equipa ${teamId} com role ${role}`)

        return {
          user_id: userId,
          team_id: teamId,
          role: role
        }
      })

      console.log('Associações a inserir:', newAssociations)

      const { error: insertError } = await supabaseClient
        .from('user_teams')
        .insert(newAssociations)

      if (insertError) {
        console.error('Erro ao inserir:', insertError)
        throw insertError
      }

      console.log('Associações inseridas com sucesso')
    }

    alert('✅ Equipas atualizadas!')
    await loadUsersList()
  } catch (error) {
    console.error('❌ Erro:', error)
    alert(`Erro: ${error.message}`)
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

    console.log('Guardando evento:', eventData)

    let result

    if (editingEventId) {
      // Editar evento existente
      const { error } = await supabaseClient
        .from('events')
        .update(eventData)
        .eq('id', editingEventId)

      if (error) throw error
      console.log('Evento atualizado com sucesso')
    } else {
      // Criar novo evento
      const { error } = await supabaseClient
        .from('events')
        .insert([eventData])

      if (error) throw error
      console.log('Evento criado com sucesso')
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
    console.log('Apagando evento:', eventId)

    const { error } = await supabaseClient
      .from('events')
      .delete()
      .eq('id', eventId)

    if (error) throw error

    console.log('Evento apagado com sucesso')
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
    option.textContent = ut.team.name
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

    console.log(`Carregando assiduidade para equipa ${teamId}, período: ${period}`)

    reportData.teamId = teamId
    reportData.period = period

    // Calcular datas do período
    const dates = calculatePeriodDates(period)
    console.log('Período:', dates)

    // Buscar dados de assiduidade
    const { data, error } = await supabaseClient
      .from('attendances')
      .select(`
        id,
        athlete_id,
        event_id,
        status,
        justification_id,
        athletes:athlete_id (id, nome, numero, posicao),
        events:event_id (id, data, tipo, team_id),
        justifications:justification_id (id, tipo, descricao)
      `)
      .eq('events.team_id', teamId)
      .gte('events.data', dates.start)
      .lte('events.data', dates.end)

    if (error) throw error

    console.log('Dados de assiduidade:', data)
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

    console.log(`Stats: ${present}/${total} atletas presentes, ${absent} faltas, ${justified} justificadas`)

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

    console.log('Athletes chart data:', sorted)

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
  createUser,
  deleteEvent,
  deleteUser,
  editEvent,
  editUser,
  editUserTeams,
  goToCalendar,
  goToDashboard,
  loadAttendanceReport,
  loadUsersList,
  saveEvent,
  saveUserTeams,
  showAttendance,
  showAttendanceReport,
  showCalendar,
  showCreateUserForm,
  showEventManagement,
  updateAttendance,
})

// ============= INICIALIZAÇÃO =============
// Inicializa a app quando a página carrega
window.addEventListener('DOMContentLoaded', initApp)