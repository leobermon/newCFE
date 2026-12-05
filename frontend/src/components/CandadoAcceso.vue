<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { isAxiosError } from 'axios'
import { bloquear, desbloquear, desbloqueado, minutosRestantes } from '@/services/acceso'

// Botón de candado: pide la clave para ver contraseñas y usar la consola (dura 1 hora).
const abierto = ref(false)
const clave = ref('')
const error = ref('')
const enviando = ref(false)
const campo = ref<HTMLInputElement | null>(null)

async function abrir() {
  abierto.value = true
  clave.value = ''
  error.value = ''
  await nextTick()
  campo.value?.focus()
}

async function enviar() {
  if (!clave.value) return
  enviando.value = true
  error.value = ''
  try {
    await desbloquear(clave.value)
    abierto.value = false
  } catch (e) {
    error.value = isAxiosError(e) && e.response?.status === 401 ? 'Clave incorrecta.' : 'No se pudo conectar con el backend.'
  } finally {
    clave.value = ''
    enviando.value = false
  }
}
</script>

<template>
  <div class="candado">
    <button
      v-if="desbloqueado"
      type="button"
      class="boton abierto"
      :title="`Desbloqueado: quedan ${minutosRestantes} min. Clic para bloquear.`"
      @click="bloquear"
    >
      🔓 Bloquear <small>{{ minutosRestantes }} min</small>
    </button>
    <button v-else type="button" class="boton" title="Ver contraseñas y usar la consola" @click="abrir">
      🔒 Desbloquear
    </button>

    <form v-if="abierto && !desbloqueado" class="globo" @submit.prevent="enviar">
      <label>
        Clave de acceso
        <input ref="campo" v-model="clave" type="password" autocomplete="off" @keydown.esc="abierto = false" />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="acciones">
        <button type="submit" class="primario" :disabled="enviando || !clave">
          {{ enviando ? 'Revisando...' : 'Desbloquear' }}
        </button>
        <button type="button" class="secundario" @click="abierto = false">Cancelar</button>
      </div>
      <p class="nota">Queda desbloqueado 1 hora en este navegador.</p>
    </form>
  </div>
</template>

<style scoped>
.candado {
  position: relative;
  flex-shrink: 0;
}

.boton {
  padding: 0.3rem 0.65rem;
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
  color: var(--color-heading);
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  cursor: pointer;
}

.boton.abierto {
  color: var(--cfe-green-dark);
  background: rgba(30, 130, 76, 0.1);
  border-color: rgba(30, 130, 76, 0.35);
}

.boton small {
  font-weight: 400;
  opacity: 0.75;
}

.globo {
  position: absolute;
  top: calc(100% + 0.35rem);
  right: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  width: 15rem;
  padding: 0.75rem;
  background: var(--color-background);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
}

.globo label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.78rem;
  font-weight: 600;
}

.globo input {
  padding: 0.4rem 0.55rem;
  font-size: 0.85rem;
  color: var(--color-text);
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.acciones {
  display: flex;
  gap: 0.4rem;
}

.primario,
.secundario {
  padding: 0.3rem 0.65rem;
  font-size: 0.78rem;
  font-weight: 600;
  border-radius: 6px;
  cursor: pointer;
}

.primario {
  color: #fff;
  background: var(--cfe-green-dark);
  border: 0;
}

.primario:disabled {
  opacity: 0.6;
  cursor: default;
}

.secundario {
  color: var(--color-text);
  background: none;
  border: 1px solid var(--color-border);
}

.error {
  margin: 0;
  font-size: 0.78rem;
  color: #c0392b;
}

.nota {
  margin: 0;
  font-size: 0.7rem;
  opacity: 0.6;
}
</style>
