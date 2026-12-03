// Cliente Supabase, criado a partir das variáveis do Vite (import.meta.env).
//
// O código da app importa o cliente deste módulo. Fica também em
// window.supabaseClient para os testes de fumo (page.evaluate) e para os
// helpers de debug na consola do browser.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_KEY

if (!url || !key) {
  console.error('Faltam VITE_SUPABASE_URL e/ou VITE_SUPABASE_KEY no ambiente do build.')
}

export const supabaseClient = createClient(url, key)

window.supabaseClient = supabaseClient
