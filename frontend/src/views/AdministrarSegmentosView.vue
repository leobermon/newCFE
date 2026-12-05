<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { prefijoDe } from '@/data/redes'
import CandadoAcceso from '@/components/CandadoAcceso.vue'
import { desbloqueado } from '@/services/acceso'
import {
  equiposRedApi,
  segmentosRedApi,
  subestacionesApi,
  type SegmentoRedApi,
  type SegmentoRedDatos,
} from '@/services/api'

const segmentos = ref<SegmentoRedApi[]>([])
const loading = ref(true)
const error = ref('')
const busqueda = ref('')
const filtroSitio = ref('')

/** Alias -> nombre largo, de la base y del archivo de equipos, para nombrar las subestaciones. */
const nombresConocidos = ref<Record<string, string>>({})

async function cargar() {
  error.value = ''
  try {
    segmentos.value = await segmentosRedApi.list()
  } catch {
    error.value = 'No se pudo conectar con el backend. ¿Está corriendo en el puerto 3000?'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await cargar()
  const [subs, equipos] = await Promise.allSettled([subestacionesApi.list(), equiposRedApi.list()])
  const nombres: Record<string, string> = {}
  if (equipos.status === 'fulfilled') for (const e of equipos.value) nombres[e.sitio] ??= e.subestacion
  if (subs.status === 'fulfilled')
    for (const s of subs.value) if (s.alias && s.nombre) nombres[s.alias.toUpperCase()] = s.nombre.toUpperCase()
  nombresConocidos.value = nombres
})

const nombreDe = (alias: string, guardado = '') => guardado || nombresConocidos.value[alias] || ''

/** Subestaciones para elegir: las que ya tienen segmentos y las conocidas, sin repetir. */
const subestaciones = computed(() => {
  const mapa = new Map<string, string>()
  for (const s of segmentos.value) if (!mapa.has(s.sitio)) mapa.set(s.sitio, nombreDe(s.sitio, s.subestacion))
  for (const [alias, nombre] of Object.entries(nombresConocidos.value)) if (!mapa.has(alias)) mapa.set(alias, nombre)
  return [...mapa].map(([alias, nombre]) => ({ alias, nombre })).sort((a, b) => a.alias.localeCompare(b.alias, 'es'))
})

const sitiosConSegmentos = computed(() => [...new Set(segmentos.value.map((s) => s.sitio))].sort((a, b) => a.localeCompare(b, 'es')))

/** Usos ya escritos, para sugerirlos en el formulario. */
const usos = computed(() => [...new Set(segmentos.value.map((s) => s.nombre))].sort())

const filtrados = computed(() => {
  const q = busqueda.value.trim().toLowerCase()
  return segmentos.value
    .filter((s) => {
      if (filtroSitio.value && s.sitio !== filtroSitio.value) return false
      if (!q) return true
      return [s.sitio, nombreDe(s.sitio, s.subestacion), s.vlan, s.nombre, s.red, s.gateway, s.broadcast].some((v) =>
        v.toLowerCase().includes(q),
      )
    })
    .sort((a, b) => a.sitio.localeCompare(b.sitio, 'es'))
})

function claseVlan(vlan: string) {
  return ['330', '360', '320', '485', '480', '950', '980'].includes(vlan) ? `vlan-${vlan}` : 'vlan-otra'
}

// ---------- Cálculo de la red ----------
const aNumero = (ip: string) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0)
const aIp = (n: number) => [24, 16, 8, 0].map((d) => Math.floor(n / 2 ** d) % 256).join('.')
const esIp = (ip: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((o) => Number(o) <= 255)
const mascaraDe = (prefijo: number) => aIp(2 ** 32 - 2 ** (32 - prefijo))

/** De /8 a /30, de la más chica a la más grande. */
const PREFIJOS = Array.from({ length: 23 }, (_, i) => 30 - i).map((p) => ({ prefijo: p, mascara: mascaraDe(p) }))

// ---------- Formulario (alta y edición) ----------
const NUEVA = '__nueva__'

type Formulario = SegmentoRedDatos & { sitioElegido: string; prefijo: number }

const vacio = (): Formulario => ({
  sitioElegido: filtroSitio.value,
  prefijo: 26,
  sitio: '',
  subestacion: '',
  vlan: '',
  nombre: '',
  red: '',
  mascara: mascaraDe(26),
  gateway: '',
  broadcast: '',
})

const formulario = ref<Formulario | null>(null)
const editandoId = ref<number | null>(null)
const guardando = ref(false)
const errorFormulario = ref('')

/** Lo calculado a partir de red y máscara; null si la red no es válida o no empieza el segmento. */
const calculo = computed(() => {
  const f = formulario.value
  if (!f || !esIp(f.red)) return null
  const tamano = 2 ** (32 - f.prefijo)
  const red = aNumero(f.red)
  const inicio = red - (red % tamano)
  return {
    alineada: inicio === red,
    inicio: aIp(inicio),
    broadcast: aIp(inicio + tamano - 1),
    gateway: aIp(inicio + tamano - 2),
    primera: aIp(inicio + 1),
    hosts: Math.max(tamano - 2, 0),
  }
})

// Máscara y broadcast salen siempre del cálculo; el gateway se propone (última IP útil) si no se ha tocado.
let gatewaySugerido = ''
watch(
  () => [formulario.value?.red, formulario.value?.prefijo],
  () => {
    const f = formulario.value
    if (!f) return
    f.mascara = mascaraDe(f.prefijo)
    const c = calculo.value
    f.broadcast = c?.alineada ? c.broadcast : ''
    if (c?.alineada && (!f.gateway || f.gateway === gatewaySugerido)) {
      f.gateway = c.gateway
      gatewaySugerido = c.gateway
    }
  },
)

function abrirAlta() {
  formulario.value = vacio()
  gatewaySugerido = ''
  editandoId.value = null
  errorFormulario.value = ''
}

function abrirEdicion(s: SegmentoRedApi) {
  const { id, ...datos } = s
  gatewaySugerido = ''
  formulario.value = { ...datos, sitioElegido: s.sitio, prefijo: prefijoDe(s.mascara) }
  editandoId.value = id
  errorFormulario.value = ''
}

function cerrarFormulario() {
  formulario.value = null
}

function mensajeError(e: unknown) {
  if (isAxiosError(e)) {
    const m = (e.response?.data as { message?: string | string[] } | undefined)?.message
    if (Array.isArray(m)) return m.join(' ')
    if (m) return m
  }
  return 'No se pudo guardar. Revisa que el backend esté corriendo.'
}

async function guardar() {
  const f = formulario.value
  if (!f) return
  if (f.sitioElegido !== NUEVA) {
    f.sitio = f.sitioElegido
    f.subestacion = subestaciones.value.find((s) => s.alias === f.sitio)?.nombre ?? ''
  }
  if (calculo.value && !calculo.value.alineada) {
    errorFormulario.value = `Con /${f.prefijo} la red debe ser ${calculo.value.inicio}.`
    return
  }
  const { sitioElegido: _s, prefijo: _p, ...datos } = f
  guardando.value = true
  errorFormulario.value = ''
  try {
    if (editandoId.value === null) await segmentosRedApi.create(datos)
    else await segmentosRedApi.update(editandoId.value, datos)
    formulario.value = null
    await cargar()
  } catch (e) {
    errorFormulario.value = mensajeError(e)
  } finally {
    guardando.value = false
  }
}

async function borrar(s: SegmentoRedApi) {
  if (!confirm(`¿Borrar el segmento VLAN ${s.vlan} ${s.nombre} (${s.red}/${prefijoDe(s.mascara)}) de ${s.sitio}?\n\nEsto no se puede deshacer.`))
    return
  try {
    await segmentosRedApi.remove(s.id)
    await cargar()
  } catch {
    error.value = `No se pudo borrar el segmento ${s.red}.`
  }
}

// Si se bloquea (o vence la hora) con el formulario abierto, se cierra.
watch(desbloqueado, (abierto) => {
  if (!abierto) formulario.value = null
})
</script>

<template>
  <main class="admin">
    <header class="barra">
      <RouterLink :to="{ name: 'redes' }" class="volver">‹ Redes por subestación</RouterLink>
      <h1>Administrar segmentos</h1>
      <span class="cuenta">{{ segmentos.length }} segmentos</span>
      <button v-if="desbloqueado" type="button" class="primario" @click="abrirAlta">+ Agregar segmento</button>
      <CandadoAcceso />
    </header>

    <section v-if="!desbloqueado" class="bloqueo">
      <p class="icono" aria-hidden="true">🔒</p>
      <h2>Página bloqueada</h2>
      <p>Para agregar, editar o borrar segmentos usa el botón <strong>Desbloquear</strong> de arriba con la clave de acceso.</p>
    </section>

    <template v-else>

    <div class="herramientas">
      <input v-model="busqueda" type="search" placeholder="Buscar subestación, VLAN, uso o IP..." />
      <select v-model="filtroSitio" aria-label="Filtrar por subestación">
        <option value="">Todas las subestaciones</option>
        <option v-for="a in sitiosConSegmentos" :key="a" :value="a">
          {{ a }}{{ nombreDe(a) ? ` — ${nombreDe(a)}` : '' }}
        </option>
      </select>
    </div>

    <p v-if="error" class="error">{{ error }}</p>
    <p v-else-if="loading" class="status">Cargando...</p>
    <p v-else-if="!filtrados.length" class="status">Sin segmentos.</p>

    <div v-else class="tabla-envoltura">
      <table>
        <thead>
          <tr>
            <th>Subestación</th>
            <th>VLAN</th>
            <th>Uso</th>
            <th>Red</th>
            <th>Máscara</th>
            <th>Gateway</th>
            <th>Broadcast</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in filtrados" :key="s.id">
            <td class="sub">
              {{ s.sitio }} <small>{{ nombreDe(s.sitio, s.subestacion) }}</small>
            </td>
            <td><span class="chip" :class="claseVlan(s.vlan)">{{ s.vlan }}</span></td>
            <td class="uso">{{ s.nombre }}</td>
            <td class="ip">{{ s.red }}/{{ prefijoDe(s.mascara) }}</td>
            <td class="ip">{{ s.mascara }}</td>
            <td class="ip">{{ s.gateway }}</td>
            <td class="ip">{{ s.broadcast }}</td>
            <td class="acciones">
              <button type="button" class="enlace" @click="abrirEdicion(s)">Editar</button>
              <button type="button" class="enlace peligro" @click="borrar(s)">Borrar</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    </template>

    <!-- Alta / edición -->
    <div v-if="formulario" class="fondo" @click.self="cerrarFormulario">
      <form class="dialogo" @submit.prevent="guardar">
        <h2>{{ editandoId === null ? 'Agregar segmento' : 'Editar segmento' }}</h2>

        <div class="campos">
          <label class="ancho">
            Subestación
            <select v-model="formulario.sitioElegido" required>
              <option value="" disabled>Elige una subestación</option>
              <option v-for="s in subestaciones" :key="s.alias" :value="s.alias">
                {{ s.alias }}{{ s.nombre ? ` — ${s.nombre}` : '' }}
              </option>
              <option :value="NUEVA">+ Otra subestación…</option>
            </select>
          </label>

          <template v-if="formulario.sitioElegido === NUEVA">
            <label>
              Alias
              <input v-model="formulario.sitio" required maxlength="20" placeholder="KNT-STAT" />
            </label>
            <label>
              Nombre de la subestación
              <input v-model="formulario.subestacion" maxlength="100" placeholder="Opcional" />
            </label>
          </template>

          <label>
            VLAN
            <input v-model="formulario.vlan" required maxlength="4" inputmode="numeric" placeholder="330" />
          </label>
          <label>
            Uso
            <input v-model="formulario.nombre" required maxlength="60" list="usos" placeholder="INTRANET" />
            <datalist id="usos">
              <option v-for="u in usos" :key="u" :value="u" />
            </datalist>
          </label>

          <label>
            Red
            <input v-model.trim="formulario.red" required inputmode="decimal" placeholder="10.28.99.0" />
          </label>
          <label>
            Máscara
            <select v-model.number="formulario.prefijo">
              <option v-for="p in PREFIJOS" :key="p.prefijo" :value="p.prefijo">/{{ p.prefijo }} — {{ p.mascara }}</option>
            </select>
          </label>

          <label>
            Gateway
            <input v-model.trim="formulario.gateway" required inputmode="decimal" />
          </label>
          <label>
            Broadcast
            <input :value="formulario.broadcast" readonly tabindex="-1" class="calculado" />
          </label>

          <p v-if="calculo" class="ancho nota" :class="{ mal: !calculo.alineada }">
            <template v-if="calculo.alineada">
              {{ calculo.hosts }} direcciones útiles: {{ calculo.primera }} a {{ calculo.gateway }}.
            </template>
            <template v-else>Con /{{ formulario.prefijo }} la red debe ser {{ calculo.inicio }}.</template>
          </p>
        </div>

        <p v-if="errorFormulario" class="error">{{ errorFormulario }}</p>

        <div class="botones">
          <button type="button" class="secundario" @click="cerrarFormulario">Cancelar</button>
          <button type="submit" class="primario" :disabled="guardando">
            {{ guardando ? 'Guardando…' : 'Guardar' }}
          </button>
        </div>
      </form>
    </div>
  </main>
</template>

<style scoped>
.admin {
  max-width: 80rem;
  margin: 0 auto;
  padding: 0.5rem;
}

.barra {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.volver {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--cfe-green-dark);
  text-decoration: none;
}

.volver:hover {
  text-decoration: underline;
}

h1 {
  font-size: 1.2rem;
  color: var(--color-heading);
}

.cuenta {
  font-size: 0.78rem;
  opacity: 0.6;
}

.barra .primario {
  margin-left: auto;
}

.herramientas {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

.herramientas input,
.herramientas select {
  padding: 0.35rem 0.6rem;
  font-size: 0.82rem;
  color: var(--color-text);
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.herramientas input {
  flex: 0 1 20rem;
}

.error {
  color: #c0392b;
}

.status {
  text-align: center;
  opacity: 0.7;
}

.tabla-envoltura {
  overflow-x: auto;
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}

th {
  padding: 0.45rem 0.6rem;
  text-align: left;
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  opacity: 0.65;
  white-space: nowrap;
  border-bottom: 1px solid var(--color-border);
}

td {
  padding: 0.35rem 0.6rem;
  border-bottom: 1px solid var(--color-border);
  white-space: nowrap;
}

tbody tr:last-child td {
  border-bottom: 0;
}

tbody tr:hover {
  background: rgba(30, 130, 76, 0.05);
}

.sub {
  font-weight: 700;
  color: var(--color-heading);
}

.sub small {
  margin-left: 0.3rem;
  font-weight: 500;
  opacity: 0.55;
}

.uso {
  font-weight: 600;
}

.ip {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-weight: 600;
  color: var(--color-heading);
}

.chip {
  display: inline-block;
  padding: 0.05rem 0.45rem;
  font-size: 0.7rem;
  font-weight: 700;
  border-radius: 999px;
  background: rgba(128, 128, 128, 0.15);
}

.vlan-330 { color: #1e6b3f; background: rgba(30, 130, 76, 0.15); }
.vlan-360 { color: #8a5a00; background: rgba(230, 160, 20, 0.18); }
.vlan-320 { color: #6a3d9a; background: rgba(106, 61, 154, 0.15); }
.vlan-485 { color: #214f86; background: rgba(47, 111, 181, 0.15); }
.vlan-480 { color: #0f6e73; background: rgba(20, 150, 160, 0.15); }
.vlan-950 { color: #a3341f; background: rgba(192, 57, 43, 0.14); }
.vlan-980 { color: #8c2a5c; background: rgba(180, 50, 110, 0.14); }

.acciones {
  text-align: right;
}

.enlace {
  padding: 0.15rem 0.4rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--cfe-green-dark);
  background: none;
  border: 0;
  cursor: pointer;
}

.enlace:hover {
  text-decoration: underline;
}

.enlace.peligro {
  color: #c0392b;
}

.primario,
.secundario {
  padding: 0.4rem 0.9rem;
  font-size: 0.82rem;
  font-weight: 600;
  border-radius: 6px;
  cursor: pointer;
}

.primario {
  color: #fff;
  background: var(--cfe-green-dark);
  border: 1px solid var(--cfe-green-dark);
}

.primario:disabled {
  opacity: 0.6;
  cursor: wait;
}

.secundario {
  color: var(--color-text);
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
}

.fondo {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.45);
}

.dialogo {
  width: 100%;
  max-width: 34rem;
  max-height: 100%;
  overflow-y: auto;
  padding: 1.25rem;
  background: var(--color-background);
  border-radius: 10px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
}

.dialogo h2 {
  margin-bottom: 0.75rem;
  font-size: 1.05rem;
  color: var(--color-heading);
}

.campos {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.65rem 0.75rem;
}

.campos label {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  font-size: 0.72rem;
  font-weight: 600;
  opacity: 0.9;
}

.ancho {
  grid-column: 1 / -1;
}

.campos input,
.campos select {
  padding: 0.4rem 0.55rem;
  font-size: 0.85rem;
  font-weight: 400;
  color: var(--color-text);
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.campos input:focus,
.campos select:focus {
  outline: 2px solid var(--cfe-green);
  outline-offset: 1px;
}

.campos input.calculado {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  opacity: 0.7;
}

.nota {
  margin: 0;
  font-size: 0.75rem;
  opacity: 0.75;
}

.nota.mal {
  color: #c0392b;
  opacity: 1;
}

.botones {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}

@media (max-width: 600px) {
  .campos {
    grid-template-columns: 1fr;
  }

  .herramientas {
    flex-direction: column;
  }
}

/* Candado */
.bloqueo {
  max-width: 28rem;
  margin: 3rem auto;
  padding: 1.5rem;
  text-align: center;
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 10px;
}

.bloqueo .icono {
  margin: 0;
  font-size: 2rem;
}

.bloqueo h2 {
  margin: 0.3rem 0 0.5rem;
  font-size: 1.05rem;
  color: var(--color-heading);
}

.bloqueo p {
  font-size: 0.85rem;
  opacity: 0.8;
}
</style>
