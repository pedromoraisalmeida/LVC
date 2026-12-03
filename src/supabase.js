// Cliente Supabase, criado a partir das variáveis do Vite (import.meta.env).
//
// PONTE TEMPORÁRIA (tarefa 1.3): o main.js ainda é um script clássico e não
// pode importar módulos, por isso o cliente fica também em window.supabaseClient.
// Este módulo corre antes do main.js (ver a ordem dos scripts no index.html).
// Na tarefa 1.4 o main.js passa a importar o cliente e a atribuição a window sai.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_KEY

if (!url || !key) {
  console.error('Faltam VITE_SUPABASE_URL e/ou VITE_SUPABASE_KEY no ambiente do build.')
}

export const supabaseClient = createClient(url, key)

window.supabaseClient = supabaseClient
