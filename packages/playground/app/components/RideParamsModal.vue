<script setup lang="ts">
import { ref } from 'vue'

const isOpen = defineModel<boolean>('open', { default: false })
const logoUrl = defineModel<string>('logoUrl', { default: '' })
const resolutionAgentNumber = defineModel<string>('resolutionAgentNumber', { default: '' })
const companyPhone = defineModel<string>('companyPhone', { default: '' })
const companyEmail = defineModel<string>('companyEmail', { default: '' })

defineProps<{
  availableResolutions: { label: string, value: string }[]
  agenteRetencion?: string
}>()

defineEmits<{
  reset: []
}>()

const logoInputRef = ref<HTMLInputElement | null>(null)

function pickLogo() {
  logoInputRef.value?.click()
}

function removeLogo() {
  logoUrl.value = ''
  if (logoInputRef.value) {
    logoInputRef.value.value = ''
  }
}

function onLogoChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return

  const reader = new FileReader()
  reader.onload = (e) => {
    const base64 = e.target?.result
    if (typeof base64 === 'string') {
      logoUrl.value = base64
    }
  }
  reader.readAsDataURL(file)
}
</script>

<template>
  <UModal
    v-model:open="isOpen"
    title="Personalizar el RIDE"
    description="Estos datos se agregan al membrete del comprobante y se guardan solo en este navegador."
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <UFormField
          label="Logotipo del emisor"
          description="Se muestra en el membrete superior"
          class="sm:col-span-2"
        >
          <div class="flex flex-wrap items-center gap-3">
            <div
              v-if="logoUrl"
              class="flex items-center gap-3 rounded-lg border border-accented bg-muted/50 p-2"
            >
              <img
                :src="logoUrl"
                alt="Logo del emisor"
                class="h-10 max-w-[120px] rounded border border-accented bg-default object-contain p-0.5"
              >
              <UButton
                icon="i-heroicons-trash"
                color="error"
                variant="ghost"
                size="xs"
                label="Quitar"
                @click="removeLogo"
              />
            </div>

            <UButton
              v-else
              icon="i-heroicons-photo"
              color="neutral"
              variant="outline"
              size="sm"
              label="Cargar logo"
              @click="pickLogo"
            />

            <input
              ref="logoInputRef"
              type="file"
              accept="image/*"
              class="hidden"
              @change="onLogoChange"
            >
          </div>
        </UFormField>

        <UFormField
          label="Resolución de agente de retención"
          :description="agenteRetencion ? `Filtrado por el agente #${agenteRetencion} del comprobante` : 'Reemplaza el código genérico del RIDE'"
          class="sm:col-span-2"
        >
          <USelect
            v-model="resolutionAgentNumber"
            :items="availableResolutions"
            icon="i-heroicons-document-check"
            placeholder="Sin resolución oficial"
            class="w-full"
          />
        </UFormField>

        <UFormField
          label="Teléfono de contacto"
          description="Dato adicional del emisor"
        >
          <UInput
            v-model="companyPhone"
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            icon="i-heroicons-phone"
            placeholder="Ej. 0991234567"
            class="w-full"
          />
        </UFormField>

        <UFormField
          label="Correo de contacto"
          description="Email informativo en el membrete"
        >
          <UInput
            v-model="companyEmail"
            type="email"
            autocomplete="email"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            icon="i-heroicons-envelope"
            placeholder="Ej. info@empresa.com"
            class="w-full"
          />
        </UFormField>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <UButton
          icon="i-heroicons-arrow-path"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Restablecer"
          @click="$emit('reset')"
        />
        <UButton
          color="primary"
          variant="solid"
          size="sm"
          label="Listo"
          @click="isOpen = false"
        />
      </div>
    </template>
  </UModal>
</template>
