<script setup lang="ts">
/* eslint-disable vue/no-v-html -- highlight.js escapa el XML de entrada; el HTML resultante solo contiene <span> de tokens */
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import hljs from 'highlight.js/lib/core'
import xmlLang from 'highlight.js/lib/languages/xml'

hljs.registerLanguage('xml', xmlLang)

const props = defineProps<{
  xml: string
  mode: 'view' | 'paste'
}>()

const isOpen = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  apply: [xml: string]
  download: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const draft = ref('')
const titleId = useId()
const pasteHintId = useId()

const source = computed(() => (props.mode === 'paste' ? draft.value : props.xml))
const hasSource = computed(() => source.value.length > 0)

// highlight.js escapa el texto de entrada, por lo que el HTML resultante es seguro
const highlighted = computed(() => {
  if (!source.value) return ''
  return hljs.highlight(source.value, { language: 'xml', ignoreIllegals: true }).value
})

/* ---------- Apertura y cierre con <dialog> nativo ---------- */

watch(isOpen, (open) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (open && !dialog.open) {
    dialog.showModal()
  } else if (!open && dialog.open) {
    dialog.close()
  }
}, { flush: 'post' })

function onClose() {
  const dialog = dialogRef.value
  const result = dialog?.returnValue ?? ''
  // El valor de retorno puede quedar obsoleto entre aperturas
  if (dialog) {
    dialog.returnValue = ''
  }
  if (result === 'apply' && draft.value.trim()) {
    emit('apply', draft.value.trim())
  }
  isOpen.value = false
}

/* ---------- Light dismiss donde `closedby` no está disponible ---------- */

let pressedOutside = false

function isOutside(event: PointerEvent) {
  const dialog = dialogRef.value
  if (!dialog) return false
  const rect = dialog.getBoundingClientRect()
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
}

function onPointerDown(event: PointerEvent) {
  pressedOutside = isOutside(event)
}

function onPointerUp(event: PointerEvent) {
  if (pressedOutside && isOutside(event)) {
    dialogRef.value?.close()
  }
  pressedOutside = false
}

onMounted(() => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
  }
})

/* ---------- Copiar al portapapeles ---------- */

const copyState = ref<'idle' | 'copied' | 'failed'>('idle')
const copyMessage = computed(() => {
  if (copyState.value === 'copied') return 'Copiado'
  if (copyState.value === 'failed') return 'No se pudo copiar'
  return ''
})

let copyTimer: ReturnType<typeof setTimeout> | undefined

async function copySource() {
  if (!source.value) return
  if (copyTimer) clearTimeout(copyTimer)

  try {
    await navigator.clipboard.writeText(source.value)
    copyState.value = 'copied'
  } catch {
    copyState.value = 'failed'
  }

  copyTimer = setTimeout(() => {
    copyState.value = 'idle'
  }, 2000)
}

onBeforeUnmount(() => {
  const dialog = dialogRef.value
  if (dialog) {
    dialog.removeEventListener('pointerdown', onPointerDown)
    dialog.removeEventListener('pointerup', onPointerUp)
  }
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <dialog
    ref="dialogRef"
    closedby="any"
    class="xml-modal"
    :aria-labelledby="titleId"
    @close="onClose"
  >
    <div class="flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-xl border border-accented bg-default shadow-xl">
      <div class="flex items-start justify-between gap-3 border-b border-accented px-4 py-3">
        <h1
          :id="titleId"
          class="text-sm font-semibold text-highlighted"
        >
          {{ mode === 'paste' ? 'Pegar código XML' : 'Código XML del comprobante' }}
        </h1>

        <form method="dialog">
          <UButton
            type="submit"
            value="cancel"
            icon="i-heroicons-x-mark"
            color="neutral"
            variant="ghost"
            size="sm"
            aria-label="Cerrar"
          />
        </form>
      </div>

      <div class="min-h-0 flex-1 overflow-auto p-4">
        <div
          v-if="mode === 'paste'"
          class="grid gap-4 lg:grid-cols-2"
        >
          <div>
            <label
              for="xml-paste-input"
              class="mb-1 block text-sm font-medium text-highlighted"
            >Contenido XML</label>
            <p
              :id="pasteHintId"
              class="mb-2 text-xs text-muted"
            >
              Pega el XML autorizado por el SRI. La vista previa se colorea mientras lo escribes.
            </p>
            <UTextarea
              id="xml-paste-input"
              v-model="draft"
              :aria-describedby="pasteHintId"
              :rows="14"
              autofocus
              variant="outline"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              class="w-full font-mono text-xs"
            />
          </div>

          <div>
            <p class="mb-1 text-sm font-medium text-highlighted">
              Vista previa
            </p>
            <pre
              tabindex="0"
              class="xml-code max-h-[50dvh] overflow-auto rounded-lg border border-accented bg-muted p-3 text-xs leading-relaxed"
            ><code v-html="highlighted" /></pre>
          </div>
        </div>

        <pre
          v-else
          tabindex="0"
          class="xml-code max-h-[60dvh] overflow-auto rounded-lg border border-accented bg-muted p-3 text-xs leading-relaxed"
        ><code v-html="highlighted" /></pre>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-accented px-4 py-3">
        <div class="flex items-center gap-2">
          <UButton
            type="button"
            :autofocus="mode === 'view'"
            :icon="copyState === 'copied' ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
            color="neutral"
            variant="outline"
            size="sm"
            label="Copiar"
            :disabled="!hasSource"
            @click="copySource"
          />
          <span
            role="status"
            class="xml-modal__status"
            :class="{ 'is-visible': copyState !== 'idle' }"
          >{{ copyMessage }}</span>
        </div>

        <form
          method="dialog"
          class="flex flex-wrap items-center gap-2"
        >
          <UButton
            v-if="mode === 'view'"
            type="button"
            icon="i-heroicons-arrow-down-tray"
            color="neutral"
            variant="outline"
            size="sm"
            label="Descargar XML"
            @click="emit('download')"
          />
          <UButton
            v-if="mode === 'paste'"
            type="button"
            icon="i-heroicons-x-mark"
            color="neutral"
            variant="ghost"
            size="sm"
            label="Limpiar"
            @click="draft = ''"
          />
          <UButton
            type="submit"
            value="cancel"
            color="neutral"
            variant="ghost"
            size="sm"
            label="Cerrar"
          />
          <UButton
            v-if="mode === 'paste'"
            type="submit"
            value="apply"
            color="primary"
            variant="solid"
            size="sm"
            label="Visualizar comprobante"
            :disabled="!draft.trim()"
          />
        </form>
      </div>
    </div>
  </dialog>
</template>

<style>
/* `display` no se fija en <dialog>: el navegador gestiona el estado cerrado */
.xml-modal {
  margin: auto;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  width: min(64rem, calc(100vw - 2rem));
  max-width: none;
  max-height: calc(100dvh - 2rem);
}

/* Evita que el scroll del modal o del fondo se propague a la página */
.xml-modal:modal {
  overscroll-behavior: contain;
}

.xml-modal::backdrop {
  background: color-mix(in oklab, var(--ui-color-neutral-950) 55%, transparent);
  overflow: hidden;
  overscroll-behavior: contain;
}

.xml-modal__status {
  opacity: 0;
  transition: opacity 150ms ease;
  font-size: 0.75rem;
  color: var(--ui-text-muted);
}

.xml-modal__status.is-visible {
  opacity: 1;
}

/* Colores de sintaxis con tokens semánticos del tema */
.xml-code {
  color: var(--ui-text);
  tab-size: 2;
}

.xml-code .hljs-tag {
  color: var(--ui-text-toned);
}

.xml-code .hljs-name {
  color: var(--ui-primary);
}

.xml-code .hljs-attr {
  color: var(--ui-info);
}

.xml-code .hljs-string {
  color: var(--ui-success);
}

.xml-code .hljs-comment {
  color: var(--ui-text-dimmed);
}

.xml-code .hljs-meta {
  color: var(--ui-text-muted);
}

.xml-code .hljs-symbol {
  color: var(--ui-warning);
}
</style>
