<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { estatusEquiposApi, type EstatusEquiposResponse } from '@/services/api'

const data = ref<EstatusEquiposResponse | null>(null)
const loading = ref(false)
const error = ref('')
const search = ref('')
const filtro = ref<'todos' | 'sin-respuesta'>('todos')

// El backend hace ping a todos los equipos cada minuto; la página se refresca al mismo ritmo.
const REFRESCO_MS = 60_000
let temporizador: ReturnType<typeof setInterval> | undefined

async function load(silencioso = false) {
  if (!silencioso) loading.value = true
  error.value = ''
  try {
    data.value = await estatusEquiposApi.list()
  } catch {
    error.value = 'No se pudo conectar con el backend. ¿Está corriendo en el puerto 3000?'
  } finally {
    loading.value = false
  }
}

// "Actualizar ping": el backend vuelve a hacer ping a todas las IPs en ese momento.
const actualizando = ref(false)

async function actualizarPing() {
  actualizando.value = true
  error.value = ''
  try {
    data.value = await estatusEquiposApi.actualizarPing()
  } catch {
    error.value = 'No se pudo actualizar el ping. ¿Está corriendo el backend?'
  } finally {
    actualizando.value = false
  }
}

const revisado = computed(() =>
  data.value?.revisado
    ? new Date(data.value.revisado).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
    : '',
)

const gruposFiltrados = computed(() => {
  if (!data.value) return []

  const q = search.value.trim().toLowerCase()

  return data.value.grupos
    .map((grupo) => ({
      ...grupo,
      equipos: grupo.equipos.filter((e) => {
        if (filtro.value === 'sin-respuesta' && e.ping) return false
        if (q && !e.nombre.toLowerCase().includes(q) && !e.ip.includes(q)) return false
        return true
      }),
    }))
    .filter((grupo) => grupo.equipos.length > 0)
})

onMounted(() => {
  void load()
  temporizador = setInterval(() => void load(true), REFRESCO_MS)
})
onUnmounted(() => clearInterval(temporizador))
</script>

<template>
  <main class="estatus">
    <div class="header-bar">
      <h1>
        Estatus Equipos
        <span v-if="revisado" class="revisado">Último echo a las {{ revisado }}</span>
      </h1>

      <button
        v-if="data"
        type="button"
        class="actualizar"
        :disabled="actualizando"
        title="Hacer ping de nuevo a todas las direcciones"
        @click="actualizarPing"
      >
        <span class="giro" :class="{ activo: actualizando }" aria-hidden="true">↻</span>
        {{ actualizando ? 'Haciendo ping...' : 'Actualizar ping' }}
      </button>

      <input
        v-if="data"
        v-model="search"
        type="search"
        class="search-input"
        placeholder="Buscar por nombre o IP..."
      />

      <div v-if="data" class="header-divider" />

      <div v-if="data" class="filtro-group">
        <button type="button" :class="{ active: filtro === 'todos' }" @click="filtro = 'todos'">
          Todos
        </button>
        <button
          type="button"
          :class="{ active: filtro === 'sin-respuesta' }"
          @click="filtro = 'sin-respuesta'"
        >
          Sin respuesta
        </button>
      </div>

      <RouterLink :to="{ name: 'administrar-equipos' }" class="administrar">Administrar equipos</RouterLink>

      <div v-if="data" class="summary">
        <div class="tile">
          <span class="tile-value">{{ data.totales.total }}</span>
          <span class="tile-label">Total</span>
        </div>
        <div class="tile ok">
          <span class="tile-value">{{ data.totales.pingOk }}</span>
          <span class="tile-label">Con ping</span>
        </div>
        <div class="tile fail">
          <span class="tile-value">{{ data.totales.total - data.totales.pingOk }}</span>
          <span class="tile-label">Sin ping</span>
        </div>
      </div>
    </div>

    <p v-if="error" class="error">{{ error }}</p>
    <p v-else-if="loading" class="status">Cargando...</p>

    <template v-else-if="data">
      <p v-if="gruposFiltrados.length === 0" class="status">Sin resultados.</p>

      <div v-else class="grupos-grid">
        <section v-for="grupo in gruposFiltrados" :key="grupo.subestacion" class="grupo">
          <h2>
            {{ grupo.subestacion }}
            <span v-if="grupo.subestacion !== grupo.alias" class="grupo-alias">{{ grupo.alias }}</span>
            <span class="grupo-count">{{ grupo.pingOk }}/{{ grupo.total }}</span>
          </h2>
          <ul class="lista">
            <li
              v-for="e in grupo.equipos"
              :key="e.id"
              class="row"
              :title="[e.comentario, e.version && `Versión ${e.version}`].filter(Boolean).join(' · ')"
            >
              <div class="info">
                <span class="ip">{{ e.ip }}</span>
                <span class="nombre">{{ e.nombre }}</span>
              </div>
              <span class="badge" :class="e.ping ? 'ok' : 'fail'">
                {{ e.ping ? 'Ping OK' : 'Sin respuesta' }}
              </span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </main>
</template>

<style scoped>
.estatus {
  max-width: 80rem;
  margin: 0 auto;
  padding: 0.5rem;
}

.header-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 0.75rem;
}

h1 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
  font-size: 1.2rem;
  color: var(--color-heading);
  white-space: nowrap;
}

.actualizar {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  flex-shrink: 0;
  padding: 0.3rem 0.65rem;
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
  color: #fff;
  background: var(--cfe-green-dark);
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.actualizar:hover:not(:disabled) {
  filter: brightness(1.12);
}

.actualizar:disabled {
  opacity: 0.75;
  cursor: wait;
}

.giro {
  display: inline-block;
  font-size: 0.9rem;
  line-height: 1;
}

.giro.activo {
  animation: girar 0.9s linear infinite;
}

@keyframes girar {
  to {
    transform: rotate(360deg);
  }
}

.header-divider {
  width: 1px;
  align-self: stretch;
  flex-shrink: 0;
  background: var(--color-border);
}

.error {
  color: #c0392b;
}

.administrar {
  flex-shrink: 0;
  padding: 0.3rem 0.65rem;
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
  color: var(--cfe-green-dark);
  text-decoration: none;
  background: rgba(30, 130, 76, 0.1);
  border: 1px solid rgba(30, 130, 76, 0.35);
  border-radius: 6px;
}

.administrar:hover {
  background: rgba(30, 130, 76, 0.18);
}

.revisado {
  font-size: 0.75rem;
  font-weight: 600;
  color: #1e824c;
}

.grupo-alias {
  margin-left: 0.35rem;
  font-size: 0.75em;
  font-weight: 600;
  opacity: 0.55;
}

.status {
  opacity: 0.7;
}

.search-input {
  flex: 0 1 12rem;
  min-width: 7rem;
  margin-left: auto;
  padding: 0.3rem 0.6rem;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-background-soft);
  color: var(--color-text);
  font-size: 0.8rem;
}

.search-input:focus {
  outline: 2px solid var(--cfe-green);
  outline-offset: 1px;
}

.filtro-group {
  display: flex;
  flex-shrink: 0;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  overflow: hidden;
}

.filtro-group button {
  padding: 0.3rem 0.65rem;
  font-size: 0.76rem;
  border: none;
  background: var(--color-background-soft);
  color: var(--color-text);
  cursor: pointer;
  white-space: nowrap;
}

.filtro-group button + button {
  border-left: 1px solid var(--color-border);
}

.filtro-group button.active {
  background: var(--cfe-green-dark);
  color: #fff;
}

.summary {
  display: flex;
  gap: 0.35rem;
  flex-shrink: 0;
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0;
  padding: 0.15rem 0.5rem;
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.tile-value {
  font-size: 0.9rem;
  line-height: 1.2;
  font-weight: 700;
  color: var(--color-heading);
}

.tile.ok .tile-value {
  color: #1e824c;
}

.tile.fail .tile-value {
  color: #c0392b;
}

.tile-label {
  font-size: 0.62rem;
  opacity: 0.65;
}

.grupos-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.65rem;
}

.grupo {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0.2rem;
  background: var(--color-background);
  border: 1px solid var(--color-border);
  border-radius: 10px;
}

.grupo h2 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.85rem;
  color: var(--color-heading);
  margin-bottom: 0.35rem;
  padding-bottom: 0.25rem;
  border-bottom: 1px solid var(--color-border);
}

.grupo-count {
  flex-shrink: 0;
  font-size: 0.72rem;
  font-weight: 400;
  opacity: 0.6;
}

.lista {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
  list-style: none;
  padding: 0 0.15rem 0 0;
  margin: 0;
  overflow-y: auto;
  max-height: 15.5rem;
  scrollbar-width: thin;
  scrollbar-color: rgba(128, 128, 128, 0.25) transparent;
}

.lista::-webkit-scrollbar {
  width: 4px;
}

.lista::-webkit-scrollbar-track {
  background: transparent;
}

.lista::-webkit-scrollbar-thumb {
  background: rgba(128, 128, 128, 0.25);
  border-radius: 999px;
}

.lista::-webkit-scrollbar-thumb:hover {
  background: rgba(128, 128, 128, 0.4);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  padding: 0.15rem 0.4rem;
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 5px;
}

.info {
  display: flex;
  align-items: baseline;
  gap: 0.35rem;
  min-width: 0;
  overflow: hidden;
}

.ip {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.65rem;
  line-height: 1.3;
  flex-shrink: 0;
  opacity: 0.6;
}

.nombre {
  font-size: 0.7rem;
  line-height: 1.3;
  font-weight: 600;
  color: var(--color-heading);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.badge {
  flex-shrink: 0;
  font-size: 0.58rem;
  font-weight: 600;
  padding: 0.12rem 0.35rem;
  border-radius: 999px;
  white-space: nowrap;
}

.badge.ok {
  color: #1e824c;
  background: rgba(30, 130, 76, 0.12);
}

.badge.fail {
  color: #c0392b;
  background: rgba(192, 57, 43, 0.12);
}

@media (max-width: 1150px) {
  .grupos-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 860px) {
  .grupos-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 640px) {
  .grupos-grid {
    grid-template-columns: 1fr;
  }

  .lista {
    max-height: 13rem;
  }

  .header-bar {
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  h1 {
    font-size: 1.05rem;
    gap: 0.3rem;
  }

  .header-divider {
    display: none;
  }

  .summary {
    justify-content: space-between;
    gap: 0.35rem;
  }

  .tile {
    padding: 0.25rem 0.4rem;
  }

  .tile-value {
    font-size: 0.85rem;
  }

  .tile-label {
    font-size: 0.55rem;
  }

  .search-input {
    flex-basis: 100%;
    padding: 0.4rem 0.6rem;
    font-size: 0.8rem;
  }

  .filtro-group {
    flex: 1;
    align-self: stretch;
  }

  .filtro-group button {
    flex: 1;
    padding: 0.35rem 0.5rem;
    font-size: 0.75rem;
  }
}
</style>
