// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  // Ajustes propios del playground
  {
    rules: {
      'vue/multi-word-component-names': 'off',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      // El visor trabaja con respuestas SOAP sin tipar del todo
      '@typescript-eslint/no-explicit-any': 'warn'
    }
  }
)
