<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue'
import { VisorXml, agentRetentionResolutions, getResolutionsByAgentCode } from '@sri-xml-viewer/vue'
import {
  useComprobantesDb,
  type IStoredComprobante,
  getTipoComprobanteLabel,
  extractTipoFromClave
} from './composables/useComprobantesDb'
import LocalHistoryModal from './components/LocalHistoryModal.vue'
import SriResponseModal, { type ISriDebugResponse } from './components/SriResponseModal.vue'
import RideParamsModal from './components/RideParamsModal.vue'
import XmlCodeModal from './components/XmlCodeModal.vue'

export type ComprobanteSource = 'sri' | 'cache' | 'upload' | 'manual'

function extractClaveAccesoFromXml(xml: string): string {
  if (!xml) return ''
  const claveMatch = xml.match(/<(?:\w+:)?claveAcceso>(\d{49})<\/(?:\w+:)?claveAcceso>/i)
  if (claveMatch) return claveMatch[1]
  const numAutMatch = xml.match(/<(?:\w+:)?numeroAutorizacion>(\d{49})<\/(?:\w+:)?numeroAutorizacion>/i)
  if (numAutMatch) return numAutMatch[1]
  return ''
}

const comprobanteSource = ref<ComprobanteSource>('manual')
const xmlInput = ref('')
const claveAcceso = ref('')
const claveError = ref('')
const resolutionAgentNumber = ref('')
const companyPhone = ref('')
const companyEmail = ref('')
const logoUrl = ref('')
const isParamsOpen = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)

const isXmlModalOpen = ref(false)
const xmlModalMode = ref<'view' | 'paste'>('view')

const lastSriResponse = ref<ISriDebugResponse | null>(null)
const isSriModalOpen = ref(false)

const fileError = ref('')
const loading = ref(false)
const toast = useToast()

/* ---------- Placeholder: mensaje con efecto de tipeo ---------- */

const placeholderMessage = 'Cargue algún documento electrónico del SRI Ecuador'
const typedMessage = ref(placeholderMessage)
let typeTimer: ReturnType<typeof setInterval> | null = null

function startTyping() {
  if (import.meta.server) return

  if (typeTimer) {
    clearInterval(typeTimer)
    typeTimer = null
  }

  // Con «reducir movimiento» se muestra el texto completo, sin animar
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    typedMessage.value = placeholderMessage
    return
  }

  typedMessage.value = ''
  let index = 0
  typeTimer = setInterval(() => {
    index += 1
    typedMessage.value = placeholderMessage.slice(0, index)
    if (index >= placeholderMessage.length && typeTimer) {
      clearInterval(typeTimer)
      typeTimer = null
    }
  }, 45)
}

watch(xmlInput, (value, oldValue) => {
  if (!value && oldValue) startTyping()
})

watch(loading, (value, oldValue) => {
  if (oldValue && !value && !xmlInput.value) startTyping()
})

onUnmounted(() => {
  if (typeTimer) clearInterval(typeTimer)
})

const {
  getComprobante,
  saveComprobante,
  deleteComprobante,
  listComprobantes,
  clearAllComprobantes
} = useComprobantesDb()

const storedList = ref<IStoredComprobante[]>([])

async function refreshStoredList() {
  storedList.value = await listComprobantes()
}

const hasInput = computed(() => claveAcceso.value.length > 0 || xmlInput.value.length > 0)

/* ---------- Parámetros del RIDE ---------- */

const activeParamsCount = computed(() => {
  let count = 0
  if (resolutionAgentNumber.value) count++
  if (companyPhone.value.trim()) count++
  if (companyEmail.value.trim()) count++
  if (logoUrl.value) count++
  return count
})

function resetAllParams() {
  resolutionAgentNumber.value = ''
  companyPhone.value = ''
  companyEmail.value = ''
  logoUrl.value = ''
  if (typeof window !== 'undefined') {
    localStorage.removeItem('sri_visor_logo')
    localStorage.removeItem('sri_visor_phone')
    localStorage.removeItem('sri_visor_email')
  }
  toast.add({
    title: 'Parámetros restablecidos',
    description: 'Se han restaurado los valores predeterminados del lector.',
    color: 'neutral'
  })
}

const xmlAgenteRetencion = computed(() => {
  if (!xmlInput.value) return ''
  const match = xmlInput.value.match(/<(?:\w+:)?agenteRetencion>([^<]+)<\/(?:\w+:)?agenteRetencion>/i)
  return match ? match[1].trim() : ''
})

const availableResolutions = computed(() => {
  const code = xmlAgenteRetencion.value
  const filtered = code ? getResolutionsByAgentCode(code) : agentRetentionResolutions
  return filtered.map(r => ({ label: r.label, value: r.value }))
})

watch(xmlAgenteRetencion, () => {
  const isValid = availableResolutions.value.some(r => r.value === resolutionAgentNumber.value)
  if (!isValid) {
    resolutionAgentNumber.value = ''
  }
})

/* ---------- Carga del comprobante ---------- */

function setXml(xml: string, source: ComprobanteSource) {
  xmlInput.value = xml
  fileError.value = ''
  claveError.value = ''
  comprobanteSource.value = source
  const extracted = extractClaveAccesoFromXml(xml)
  if (extracted && extracted !== claveAcceso.value) {
    claveAcceso.value = extracted
  }
}

function pickFile() {
  fileInputRef.value?.click()
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  const reader = new FileReader()
  reader.onload = (e) => {
    const text = e.target?.result
    if (typeof text === 'string') {
      setXml(text, 'upload')
    }
  }
  reader.onerror = () => {
    fileError.value = 'No se pudo leer el archivo XML.'
  }
  reader.readAsText(file)
  // Permite volver a elegir el mismo archivo
  input.value = ''
}

function openXmlModal(mode: 'view' | 'paste') {
  xmlModalMode.value = mode
  isXmlModalOpen.value = true
}

function onXmlApply(xml: string) {
  setXml(xml, 'manual')
}

function clearXml() {
  xmlInput.value = ''
  claveAcceso.value = ''
  claveError.value = ''
  fileError.value = ''
  comprobanteSource.value = 'manual'
}

function onClaveAccesoUpdate(val: string) {
  claveAcceso.value = (val || '').replace(/\D+/g, '').slice(0, 49)
  claveError.value = ''
}

watch(claveAcceso, (newVal, oldVal) => {
  const digits = (newVal || '').replace(/\D+/g, '').slice(0, 49)
  if (digits !== newVal) {
    claveAcceso.value = digits
    return
  }
  if (oldVal && !newVal.trim() && xmlInput.value) {
    clearXml()
  }
})

/* ---------- Historial local ---------- */

async function loadStoredComprobante(item: IStoredComprobante) {
  comprobanteSource.value = 'cache'
  claveAcceso.value = item.claveAcceso
  xmlInput.value = item.xml
  claveError.value = ''
  toast.add({
    title: 'Comprobante cargado',
    description: `${getTipoComprobanteLabel(item.tipoComprobante)} recuperado del almacenamiento local.`,
    color: 'info'
  })
}

async function handleRemoveStored(clave: string) {
  await deleteComprobante(clave)
  await refreshStoredList()
  toast.add({
    title: 'Comprobante eliminado',
    description: 'El comprobante ha sido borrado de IndexedDB.',
    color: 'neutral'
  })
}

async function handleClearAll() {
  await clearAllComprobantes()
  await refreshStoredList()
  toast.add({
    title: 'Historial vaciado',
    description: 'Se eliminaron todos los comprobantes de la base de datos del navegador.',
    color: 'neutral'
  })
}

/* ---------- Consulta al SRI ---------- */

function validateClave(): boolean {
  const value = claveAcceso.value.trim()

  if (!value) {
    claveError.value = 'Ingresa la clave de acceso de 49 dígitos.'
    return false
  }

  if (value.length !== 49) {
    claveError.value = `La clave de acceso debe tener 49 dígitos (ingresaste ${value.length}).`
    return false
  }

  claveError.value = ''
  return true
}

async function onSubmit() {
  if (!validateClave()) {
    document.getElementById('clave-acceso')?.focus()
    return
  }
  await searchByClave()
}

async function searchByClave() {
  const cleanClave = claveAcceso.value.trim()
  if (!cleanClave) return

  try {
    loading.value = true
    fileError.value = ''
    xmlInput.value = ''
    // 1. Verificar si ya existe en la base de datos local (IndexedDB)
    const cached = await getComprobante(cleanClave)
    if (cached) {
      comprobanteSource.value = 'cache'
      xmlInput.value = cached.xml
      loading.value = false
      toast.add({
        title: 'Comprobante recuperado de caché local',
        description: `Cargado desde IndexedDB (${getTipoComprobanteLabel(cached.tipoComprobante)} - ${cached.ambiente}).`,
        color: 'success'
      })
      return
    }

    // 2. Si no está en caché, consultar al SRI
    const response = await $fetch<ISriDebugResponse & { xml?: string }>('/api/sri', {
      method: 'POST',
      body: { claveAcceso: cleanClave }
    })

    lastSriResponse.value = response

    if (response.success && response.xml) {
      comprobanteSource.value = 'sri'
      xmlInput.value = response.xml

      // 3. Guardar en IndexedDB para consultas futuras
      const tipoCode = extractTipoFromClave(cleanClave)
      await saveComprobante({
        claveAcceso: cleanClave,
        xml: response.xml,
        ambiente: response.ambiente || 'PRODUCCIÓN',
        numeroAutorizacion: response.numeroAutorizacion || cleanClave,
        fechaAutorizacion: response.fechaAutorizacion || '',
        tipoComprobante: tipoCode,
        createdAt: Date.now()
      })
      await refreshStoredList()

      toast.add({
        title: 'Comprobante obtenido y guardado',
        description: `El comprobante se obtuvo del SRI (${response.ambiente}) y se guardó en la base de datos local.`,
        color: 'success',
        actions: [
          {
            label: 'Ver respuesta SRI',
            color: 'neutral',
            onClick: () => {
              isSriModalOpen.value = true
            }
          }
        ]
      })
    } else {
      let errors = response.mensajes?.map((m: any) => `[${m.identificador || 'SRI'}] ${m.mensaje}`).join('\n') || 'No se pudo obtener el comprobante.'
      if (
        errors.includes('does not match certificate\'s altnames')
        || errors.includes('is not in the cert\'s list')
        || errors.includes('altnames')
        || errors.includes('no respondió')
        || errors.includes('reintente')
      ) {
        errors = 'El servidor del SRI no respondió adecuadamente o no está disponible temporalmente. Por favor, reintente la consulta; es muy probable que funcione en el segundo intento.'
      }

      const isConnectionError = response.estado === 'ERROR_CONEXION' || response.estado === 'ERROR_SRI_CONEXION' || errors.includes('no respondió') || errors.includes('disponible') || errors.includes('reintente')

      const toastActions: any[] = []
      if (isConnectionError) {
        toastActions.push({
          label: 'Reintentar',
          color: 'primary',
          onClick: () => {
            searchByClave()
          }
        })
      }
      toastActions.push({
        label: 'Ver respuesta SRI',
        color: 'neutral',
        onClick: () => {
          isSriModalOpen.value = true
        }
      })

      toast.add({
        title: `Error del SRI - ${response.estado}`,
        description: errors,
        color: 'error',
        duration: isConnectionError ? 12000 : 8000,
        actions: toastActions
      })
    }
  } catch (error: any) {
    console.error('Error al buscar clave de acceso:', error)
    let errMsg = error.data?.message || error.message || 'Ocurrió un error inesperado al conectar con el servidor local.'
    if (
      errMsg.includes('does not match certificate\'s altnames')
      || errMsg.includes('is not in the cert\'s list')
      || errMsg.includes('altnames')
      || errMsg.includes('no respondió')
      || errMsg.includes('reintente')
      || errMsg.includes('ECONNRESET')
      || errMsg.includes('ETIMEDOUT')
      || errMsg.includes('ENOTFOUND')
      || errMsg.includes('hang up')
    ) {
      errMsg = 'El servidor del SRI no respondió adecuadamente o no está disponible temporalmente. Por favor, reintente la consulta; es muy probable que funcione en el segundo intento.'
    }

    const isConnectionError = errMsg.includes('no respondió') || errMsg.includes('disponible') || errMsg.includes('reintente')

    lastSriResponse.value = {
      success: false,
      estado: 'ERROR_RED',
      claveAcceso: cleanClave,
      numeroComprobantes: '0',
      mensajes: [{
        identificador: 'NET-ERR',
        mensaje: errMsg,
        tipo: 'ERROR'
      }],
      rawResponseData: error.data || error
    }

    const errorActions: any[] = []
    if (isConnectionError) {
      errorActions.push({
        label: 'Reintentar',
        color: 'primary',
        onClick: () => {
          searchByClave()
        }
      })
    }
    errorActions.push({
      label: 'Ver respuesta SRI',
      color: 'neutral',
      onClick: () => {
        isSriModalOpen.value = true
      }
    })

    toast.add({
      title: 'Error de red / API',
      description: errMsg,
      color: 'error',
      duration: isConnectionError ? 12000 : 8000,
      actions: errorActions
    })
  } finally {
    loading.value = false
  }
}

/* ---------- Exportación ---------- */

function downloadXml() {
  if (!xmlInput.value) return

  const blob = new Blob([xmlInput.value], { type: 'text/xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url

  let filename = 'comprobante.xml'
  if (claveAcceso.value && claveAcceso.value.trim().length === 49) {
    filename = `${claveAcceso.value.trim()}.xml`
  } else {
    const match = xmlInput.value.match(/<claveAcceso>(\d{49})<\/claveAcceso>/)
    if (match) {
      filename = `${match[1]}.xml`
    } else {
      const numAutMatch = xmlInput.value.match(/<numeroAutorizacion>(\d{49})<\/numeroAutorizacion>/)
      if (numAutMatch) {
        filename = `${numAutMatch[1]}.xml`
      }
    }
  }

  a.download = filename
  a.click()
  URL.revokeObjectURL(url)

  toast.add({
    title: 'Descarga iniciada',
    description: `El archivo ${filename} se ha descargado correctamente.`,
    color: 'success'
  })
}

const print = () => {
  window.print()
}

/* ---------- Persistencia de parámetros ---------- */

onMounted(async () => {
  if (!xmlInput.value) startTyping()

  if (typeof window !== 'undefined') {
    const savedLogo = localStorage.getItem('sri_visor_logo')
    if (savedLogo) {
      logoUrl.value = savedLogo
    }
    const savedPhone = localStorage.getItem('sri_visor_phone')
    if (savedPhone) {
      companyPhone.value = savedPhone
    }
    const savedEmail = localStorage.getItem('sri_visor_email')
    if (savedEmail) {
      companyEmail.value = savedEmail
    }
  }
  await refreshStoredList()
})

watch(companyPhone, (val) => {
  if (typeof window === 'undefined') return
  const clean = val.trim()
  if (clean) {
    localStorage.setItem('sri_visor_phone', clean)
  } else {
    localStorage.removeItem('sri_visor_phone')
  }
})

watch(companyEmail, (val) => {
  if (typeof window === 'undefined') return
  const clean = val.trim()
  if (clean) {
    localStorage.setItem('sri_visor_email', clean)
  } else {
    localStorage.removeItem('sri_visor_email')
  }
})

watch(logoUrl, (val) => {
  if (typeof window === 'undefined') return
  if (val) {
    localStorage.setItem('sri_visor_logo', val)
  } else {
    localStorage.removeItem('sri_visor_logo')
  }
})

useSeoMeta({
  title: 'Lector online de comprobantes electrónicos de Ecuador | Descargar factura con clave de acceso SRI',
  ogTitle: 'Lector online de comprobantes electrónicos de Ecuador | Descargar factura con clave de acceso SRI',
  ogUrl: 'https://sxv.clopezpro.com/',
  description: 'Lector online de comprobantes electrónicos de Ecuador. Descargar factura con clave de acceso o archivo XML. Visualiza, valida y convierte a PDF comprobantes del SRI.',
  ogDescription: 'Lector online de comprobantes electrónicos de Ecuador: consulta y descarga tu factura con clave de acceso o archivo XML del SRI. Visualiza y exporta a PDF gratis.',
  ogImage: 'https://sxv.clopezpro.com/og-image.jpg',
  ogImageSecureUrl: 'https://sxv.clopezpro.com/og-image.jpg',
  ogImageType: 'image/jpeg',
  ogImageWidth: '1200',
  ogImageHeight: '630',
  ogImageAlt: 'Lector online de comprobantes electrónicos de Ecuador',
  twitterCard: 'summary_large_image',
  twitterTitle: 'Lector online de comprobantes electrónicos de Ecuador | Descargar factura con clave de acceso SRI',
  twitterDescription: 'Lector online de comprobantes electrónicos de Ecuador. Descarga factura con clave de acceso o archivo XML y convierte a PDF.',
  twitterImage: 'https://sxv.clopezpro.com/og-image.jpg',
  twitterImageAlt: 'Lector online de comprobantes electrónicos de Ecuador'
})

useHead({
  link: [
    { rel: 'canonical', href: 'https://sxv.clopezpro.com/' }
  ],
  script: [
    {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'Lector online de comprobantes electrónicos de Ecuador',
        alternateName: [
          'Lector de comprobantes electrónicos SRI',
          'Descargar factura con clave de acceso',
          'Visualizador SRI Ecuador',
          'SXV Lector SRI'
        ],
        url: 'https://sxv.clopezpro.com/',
        image: 'https://sxv.clopezpro.com/og-image.jpg',
        description: 'Lector online y visualizador de comprobantes electrónicos autorizados por el SRI Ecuador. Consulta y descarga facturas con clave de acceso o archivo XML y convierte a PDF.',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'All',
        inLanguage: 'es-EC',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD'
        }
      })
    }
  ]
})
</script>

<template>
  <UApp>
    <div class="app-shell flex min-h-dvh flex-col bg-default">
      <a
        href="#main-content"
        class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-inverted"
      >
        Saltar al contenido principal
      </a>

      <!-- Cabecera -->
      <header class="sticky top-0 z-20 border-b border-accented bg-default/85 backdrop-blur print:hidden">
        <div class="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div class="flex min-w-0 items-center gap-3">
            <img
              src="/logo.png"
              alt=""
              width="36"
              height="36"
              class="size-9 shrink-0 rounded-full"
            >
            <div class="min-w-0">
              <p class="truncate text-sm font-semibold text-highlighted">
                Lector de comprobantes SRI
              </p>
              <p class="hidden truncate text-xs text-muted sm:block">
                Facturas, notas de crédito, retenciones y más
              </p>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <ClientOnly>
              <LocalHistoryModal
                :items="storedList"
                @load="loadStoredComprobante"
                @remove="handleRemoveStored"
                @clear="handleClearAll"
              />
            </ClientOnly>

            <UTooltip
              text="Personalizar el RIDE: logo, contacto y resolución"
              placement="bottom"
            >
              <UButton
                icon="i-heroicons-adjustments-horizontal"
                color="neutral"
                variant="outline"
                aria-label="Personalizar el RIDE"
                @click="isParamsOpen = true"
              >
                <span class="hidden sm:inline">Personalizar</span>
                <UBadge
                  v-if="activeParamsCount > 0"
                  :label="String(activeParamsCount)"
                  color="primary"
                  variant="subtle"
                  size="xs"
                />
              </UButton>
            </UTooltip>

            <UColorModeButton />
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabindex="-1"
        class="mx-auto w-full max-w-2xl flex-1 border-x border-b border-accented px-4 py-6 focus:outline-none"
      >
        <search class="block">
          <form
            novalidate
            class="space-y-3"
            @submit.prevent="onSubmit"
          >
            <div>
              <div class=" flex items-baseline justify-between gap-1">
                <label
                  for="clave-acceso"
                  class="text-sm font-medium text-highlighted"
                >Clave de acceso / Numero de autorizacion </label>
                <span
                  class="font-mono text-xs tabular-nums text-muted"
                  aria-hidden="true"
                >{{ claveAcceso.length }}/49</span>
              </div>
              <p
                id="clave-acceso-hint"
                class="mb-2 text-xs text-muted"
              >
                Los 49 dígitos del comprobante autorizado por el SRI.
              </p>

              <div class="flex flex-col gap-1 sm:flex-row">
                <UInput
                  id="clave-acceso"
                  :model-value="claveAcceso"
                  name="claveAcceso"
                  type="text"
                  size="xl"
                  variant="outline"
                  icon="i-heroicons-key"
                  class="w-full"
                  :ui="{
                    base: 'min-h-12 w-full font-mono text-base tracking-tight tabular-nums text-highlighted'
                  }"
                  inputmode="numeric"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="none"
                  spellcheck="false"
                  enterkeyhint="search"
                  required
                  maxlength="49"
                  pattern="[0-9]{49}"
                  placeholder="Coloca aquí la clave de acceso"
                  :aria-describedby="claveError ? 'clave-acceso-hint clave-acceso-error' : 'clave-acceso-hint'"
                  :aria-invalid="claveError ? 'true' : undefined"
                  :disabled="loading"
                  @update:model-value="onClaveAccesoUpdate"
                />

                <UButton
                  type="submit"
                  size="xl"
                  class="min-h-12 shrink-0"
                  icon="i-heroicons-magnifying-glass"
                  color="primary"
                  variant="solid"
                  :label="loading ? 'Buscando…' : 'Buscar'"
                  :loading="loading"
                />
              </div>

              <p
                v-if="claveError"
                id="clave-acceso-error"
                role="status"
                class="mt-2 text-xs text-error"
              >
                {{ claveError }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <UButton
                type="button"
                icon="i-heroicons-arrow-up-tray"
                color="neutral"
                variant="outline"
                size="sm"
                label="Subir XML"
                @click="pickFile"
              />
              <UButton
                type="button"
                icon="i-heroicons-code-bracket"
                color="neutral"
                variant="outline"
                size="sm"
                label="Pegar XML"
                @click="openXmlModal('paste')"
              />
              <UButton
                v-if="hasInput"
                type="button"
                icon="i-heroicons-x-mark"
                color="neutral"
                variant="ghost"
                size="sm"
                label="Limpiar"
                @click="clearXml"
              />
              <UButton
                v-if="xmlInput"
                type="button"
                icon="i-heroicons-eye"
                color="neutral"
                variant="outline"
                size="sm"
                label="Ver XML"
                @click="openXmlModal('view')"
              />
              <UButton
                v-if="xmlInput"
                type="button"
                icon="i-heroicons-arrow-down-tray"
                color="neutral"
                variant="outline"
                size="sm"
                label="Descargar XML"
                @click="downloadXml"
              />
              <UButton
                v-if="xmlInput"
                type="button"
                icon="i-heroicons-printer"
                color="primary"
                variant="solid"
                size="sm"
                label="Imprimir"
                @click="print"
              />
            </div>

            <p
              v-if="fileError"
              role="status"
              class="text-xs text-error"
            >
              {{ fileError }}
            </p>

            <input
              ref="fileInputRef"
              type="file"
              name="archivoXml"
              accept=".xml,text/xml,application/xml"
              class="sr-only"
              tabindex="-1"
              aria-hidden="true"
              @change="onFileChange"
            >
          </form>
        </search>

        <!-- La consulta al SRI no devolvió un comprobante autorizado -->
        <UAlert
          v-if="!xmlInput && lastSriResponse && !lastSriResponse.success"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          title="El SRI no retornó un comprobante autorizado"
          :description="`La consulta finalizó con estado «${lastSriResponse.estado}». Revisa la respuesta técnica para ver los mensajes del SRI.`"
          class="mt-6 print:hidden"
        >
          <template #actions>
            <div class="flex flex-wrap gap-2">
              <UButton
                icon="i-heroicons-bug-ant"
                color="warning"
                variant="solid"
                size="xs"
                label="Ver respuesta del SRI"
                @click="isSriModalOpen = true"
              />
              <UButton
                icon="i-heroicons-arrow-path"
                color="neutral"
                variant="outline"
                size="xs"
                label="Reintentar"
                :loading="loading"
                @click="searchByClave"
              />
            </div>
          </template>
        </UAlert>

        <!-- Visor del RIDE -->
         </main>
         <div class="mx-auto w-full max-w-4xl flex-1 ">
          <div
            v-if="xmlInput"
            class="sri-xml-viewer mt-6 mb-2 overflow-hidden rounded-none border-dashed border border-accented bg-default"
          >
            <div class="w-full overflow-x-auto p-4 sm:p-6">
              <div class="min-w-[800px] print:min-w-0">
                <VisorXml
                  :xml="xmlInput"
                  :logo-url="logoUrl"
                  :resolution-agent-number="resolutionAgentNumber"
                  :company-phone="companyPhone"
                  :company-email="companyEmail"
                />
              </div>
            </div>
          </div>
          <!-- Placeholder: skeleton durante la consulta, mensaje tipeado sin comprobante -->
          <div
            v-else
            class="mt-6 mb-2 overflow-hidden rounded-none border border-dashed border-accented bg-default print:hidden"
            :aria-busy="loading ? 'true' : undefined"
          >
            <!-- Consulta en curso: skeleton del RIDE -->
            <template v-if="loading">
              <p
                role="status"
                class="flex items-center justify-center gap-2 border-b border-dashed border-accented px-4 py-3 text-center text-sm text-muted"
              >
                <UIcon
                  name="i-heroicons-arrow-path"
                  class="size-4 shrink-0 animate-spin motion-reduce:animate-none"
                />
                <span>Consultando el comprobante…</span>
              </p>

              <div
                class="animate-pulse space-y-6 p-4 motion-reduce:animate-none sm:p-6"
                aria-hidden="true"
              >
                <!-- Membrete: emisor y clave de acceso -->
                <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div class="flex items-start gap-3">
                    <div class="size-14 shrink-0 rounded-md bg-elevated" />
                    <div class="space-y-2">
                      <div class="h-4 w-40 rounded-md bg-elevated" />
                      <div class="h-3 w-56 rounded-md bg-elevated" />
                      <div class="h-3 w-32 rounded-md bg-elevated" />
                    </div>
                  </div>

                  <div class="w-full space-y-2 sm:w-64">
                    <div class="h-3 w-24 rounded-md bg-elevated" />
                    <div class="h-9 w-full rounded-md bg-elevated" />
                    <div class="h-3 w-28 rounded-md bg-elevated" />
                  </div>
                </div>

                <!-- Datos del comprobante -->
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div
                    v-for="n in 3"
                    :key="`dato-${n}`"
                    class="h-14 rounded-md bg-elevated"
                  />
                </div>

                <!-- Detalle -->
                <div class="space-y-2">
                  <div class="h-8 w-full rounded-md bg-accented" />
                  <div
                    v-for="n in 5"
                    :key="`fila-${n}`"
                    class="flex items-center gap-3"
                  >
                    <div class="h-5 w-16 shrink-0 rounded-md bg-elevated" />
                    <div class="h-5 flex-1 rounded-md bg-elevated" />
                    <div class="h-5 w-20 shrink-0 rounded-md bg-elevated" />
                    <div class="h-5 w-20 shrink-0 rounded-md bg-elevated" />
                    <div class="h-5 w-24 shrink-0 rounded-md bg-elevated" />
                  </div>
                </div>

                <!-- Totales -->
                <div class="flex justify-end">
                  <div class="w-full space-y-2 sm:w-64">
                    <div class="h-4 w-full rounded-md bg-elevated" />
                    <div class="h-4 w-5/6 rounded-md bg-elevated" />
                    <div class="h-6 w-2/3 rounded-md bg-accented" />
                  </div>
                </div>
              </div>
            </template>

            <!-- Sin comprobante cargado: mensaje con efecto de tipeo -->
            <div v-else class="flex flex-col items-center px-4 py-10 text-center sm:py-12">
              <UIcon
                name="i-heroicons-document-text"
                class="mb-3 size-8 shrink-0 text-muted"
              />
              <p
                class="text-base font-medium text-highlighted sm:text-lg"
                :aria-label="placeholderMessage"
              >
                <span aria-hidden="true">{{ typedMessage }}</span><span
                  aria-hidden="true"
                  class="typewriter-caret ml-0.5 inline-block h-[1.05em] w-0.5 bg-primary"
                />
              </p>
              <p class="mt-2 max-w-md text-sm text-muted">
                Busca por clave de acceso, sube un archivo XML o pega el contenido del comprobante.
              </p>
            </div>
          </div>
        </div>


      <XmlCodeModal
        v-model:open="isXmlModalOpen"
        :xml="xmlInput"
        :mode="xmlModalMode"
        @apply="onXmlApply"
        @download="downloadXml"
      />

      <ClientOnly>
        <SriResponseModal
          v-model:open="isSriModalOpen"
          :response="lastSriResponse"
        />
        <RideParamsModal
          v-model:open="isParamsOpen"
          v-model:logo-url="logoUrl"
          v-model:resolution-agent-number="resolutionAgentNumber"
          v-model:company-phone="companyPhone"
          v-model:company-email="companyEmail"
          :available-resolutions="availableResolutions"
          :agente-retencion="xmlAgenteRetencion"
          @reset="resetAllParams"
        />
      </ClientOnly>
    </div>
  </UApp>
</template>

<style>
/* Placeholder: cursor parpadeante del efecto de tipeo */
@keyframes typewriter-caret {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0;
  }
}

.typewriter-caret {
  animation: typewriter-caret 1s step-end infinite;
}

@media (prefers-reduced-motion: reduce) {
  .typewriter-caret {
    animation: none;
  }
}

/* Print Styles to output just the invoice viewer */
@media print {
  /* Force exact color reproduction of backgrounds and borders */
  * {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  /* Force light mode color tokens globally during print, overriding any dark mode states */
  html,
  body,
  .dark,
  :root,
  * {
    --ui-bg: white !important;
    --ui-bg-muted: #f9fafb !important;
    --ui-bg-elevated: #f3f4f6 !important;
    --ui-bg-accented: #e5e7eb !important;
    --ui-bg-inverted: #111827 !important;

    --ui-text-dimmed: #000000 !important;
    --ui-text-muted: #000000 !important;
    --ui-text-toned: #000000 !important;
    --ui-text: #000000 !important;
    --ui-text-highlighted: #000000 !important;
    --ui-text-inverted: white !important;

    --ui-border: #e5e7eb !important;
    --ui-border-muted: #f3f4f6 !important;
    --ui-border-accented: #d1d5db !important;

    /* Override primary theme color for high contrast print output (e.g. dark green) */
    --ui-primary: #15803d !important;
    --ui-error: #dc2626 !important;
  }

  body {
    background-color: white !important;
    color: black !important;
    font-size: 11px !important;
  }

  /* Hide playground shell elements */
  header,
  footer,
  nav,
  aside,
  search,
  dialog,
  button,
  .print-hidden,
  .print\:hidden {
    display: none !important;
  }

  .app-shell {
    min-height: auto !important;
    background: transparent !important;
    gap: 0 !important;
    padding: 0 !important;
    margin: 0 !important;
  }

  /* Reset main layout to block, utilizing full A4 width */
  main {
    display: block !important;
    width: 100% !important;
    max-width: 100% !important;
    padding: 0 !important;
    margin: 0 !important;
    gap: 0 !important;
    border: 0 !important;
  }

  /* Strip all card container decoration and padding */
  .sri-xml-viewer {
    border: none !important;
    box-shadow: none !important;
    background: transparent !important;
    padding: 0 !important;
    margin: 0 !important;
    border-radius: 0 !important;
    overflow: visible !important;
  }

  .sri-xml-viewer > div {
    padding: 0 !important;
    margin: 0 !important;
    overflow: visible !important;
  }

  /* Enhance printed tables borders and contrast */
  table {
    border-collapse: collapse !important;
    width: 100% !important;
  }

  th, td {
    border: 1px solid #000 !important;
    padding: 4px 6px !important;
  }
}
</style>
