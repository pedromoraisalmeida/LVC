import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.mjs'],
    // As datas da app são calculadas na hora local de Portugal.
    env: { TZ: 'Europe/Lisbon' },
  },
})
