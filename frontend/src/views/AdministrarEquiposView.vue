<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import CandadoAcceso from '@/components/CandadoAcceso.vue'
import TerminalSsh from '@/components/TerminalSsh.vue'
import { desbloqueado } from '@/services/acceso'
import { equiposRedApi, subestacionesApi, type EquipoRed, type EquipoRedDatos } from '@/services/api'

const equipos = ref<EquipoRed[]>([])
const loading = ref(true)
const error = ref('')
const busqueda = ref('')
const filtroSitio = ref('')

/** Subestaciones de la base (alias -> nombre largo), para ofrecerlas en el formulario. */
const subestacionesBase = ref<{ alias: string; nombre: string }[]>([])

async function cargar() {
  error.value = ''
  // Toda la página está detrás del candado: sin desbloquear no se pide nada.
  if (!desbloqueado.value) {
    equipos.value = []
    loading.value = false
    return
  }
  try {
    equipos.value = await equiposRedApi.list()
  } catch {
    error.value = 'No se pudo conectar con el backend. ¿Está corriendo en el puerto 3000?'
  } finally {
    loading.value = false
  }
}

// Al desbloquear se cargan los equipos; al bloquear (o vencer la hora) se cierra todo.
watch(desbloqueado, () => {
  visibles.clear()
  consola.value = null
  formulario.value = null
  void cargar()
})

onMounted(async () => {
  await cargar()
  try {
    subestacionesBase.value = (await subestacionesApi.list())
      .filter((s) => s.alias && s.nombre)
      .map((s) => ({ alias: s.alias!.toUpperCase(), nombre: s.nombre!.toUpperCase() }))
  } catch {
    // Sin la base solo se ofrecen las subestaciones que ya tienen equipos.
  }
})

/** Subestaciones para elegir: las que ya tienen equipos y las de la base, sin repetir. */
const subestaciones = computed(() => {
  const mapa = new Map<string, string>()
  for (const e of equipos.value) if (!mapa.has(e.sitio)) mapa.set(e.sitio, e.subestacion)
  for (const s of subestacionesBase.value) if (!mapa.has(s.alias)) mapa.set(s.alias, s.nombre)
  return [...mapa].map(([alias, nombre]) => ({ alias, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
})

/** Solo las que tienen equipos, para el filtro. */
const sitiosConEquipos = computed(() => {
  const mapa = new Map<string, string>()
  for (const e of equipos.value) if (!mapa.has(e.sitio)) mapa.set(e.sitio, e.subestacion)
  return [...mapa].map(([alias, nombre]) => ({ alias, nombre }))
})

const filtrados = computed(() => {
  const q = busqueda.value.trim().toLowerCase()
  return equipos.value.filter((e) => {
    if (filtroSitio.value && e.sitio !== filtroSitio.value) return false
    if (!q) return true
    return [e.nombre, e.ip, e.modelo, e.usuario, e.loopback1, e.loopback2, e.subestacion, e.sitio].some((v) =>
      v.toLowerCase().includes(q),
    )
  })
})

// ---------- Contraseñas ocultas ----------
const visibles = reactive(new Set<number>())
function alternarClave(id: number) {
  if (visibles.has(id)) visibles.delete(id)
  else visibles.add(id)
}

// ---------- Conectar ----------
const consola = ref<{ nombre: string; ip: string; usuario: string; contrasena: string } | null>(null)

function conectar(e: EquipoRed) {
  if (e.acceso === 'browser') window.open(`http://${e.ip}`, '_blank', 'noopener')
  else consola.value = { nombre: e.nombre, ip: e.ip, usuario: e.usuario, contrasena: e.contrasena }
}

// ---------- Formulario (alta y edición) ----------
const NUEVA = '__nueva__'

const vacio = (): EquipoRedDatos & { sitioElegido: string } => ({
  sitioElegido: filtroSitio.value,
  sitio: '',
  subestacion: '',
  nombre: '',
  ip: '',
  usuario: '',
  contrasena: '',
  loopback1: '',
  loopback2: '',
  modelo: '',
  acceso: 'ssh',
  comentario: '',
  version: '',
})

const formulario = ref<ReturnType<typeof vacio> | null>(null)
const editandoId = ref<number | null>(null)
const guardando = ref(false)
const errorFormulario = ref('')
const verClaveFormulario = ref(false)

function abrirAlta() {
  formulario.value = vacio()
  editandoId.value = null
  errorFormulario.value = ''
  verClaveFormulario.value = false
}

function abrirEdicion(e: EquipoRed) {
  const { id, ...datos } = e
  formulario.value = { ...datos, sitioElegido: e.sitio }
  editandoId.value = id
  errorFormulario.value = ''
  verClaveFormulario.value = false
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
  // La subestación sale de la lista o, si es nueva, de los dos campos que se escriben.
  if (f.sitioElegido !== NUEVA) {
    const s = subestaciones.value.find((x) => x.alias === f.sitioElegido)
    f.sitio = s?.alias ?? ''
    f.subestacion = s?.nombre ?? ''
  }
  const { sitioElegido: _, ...datos } = f
  guardando.value = true
  errorFormulario.value = ''
  try {
    if (editandoId.value === null) await equiposRedApi.create(datos)
    else await equiposRedApi.update(editandoId.value, datos)
    formulario.value = null
    await cargar()
  } catch (e) {
    errorFormulario.value = mensajeError(e)
  } finally {
    guardando.value = false
  }
}

async function borrar(e: EquipoRed) {
  if (!confirm(`¿Borrar el equipo "${e.nombre}" (${e.ip}) de ${e.subestacion}?\n\nEsto no se puede deshacer.`)) return
  try {
    await equiposRedApi.remove(e.id)
    await cargar()
  } catch {
    error.value = `No se pudo borrar "${e.nombre}".`
  }
}
</script>

<template>
  <main class="admin">
    <header class="barra">
      <RouterLink :to="{ name: 'estatus-equipos' }" class="volver">‹ Estatus equipos</RouterLink>
      <h1>Administrar equipos</h1>
      <span class="cuenta">{{ equipos.length }} equipos</span>
      <button v-if="desbloqueado" type="button" class="primario" @click="abrirAlta">+ Agregar equipo</button>
      <CandadoAcceso />
    </header>

    <section v-if="!desbloqueado" class="bloqueo">
      <p class="icono" aria-hidden="true">🔒</p>
      <h2>Página bloqueada</h2>
      <p>Aquí se ven y se editan usuarios y contraseñas de los equipos. Usa el botón <strong>Desbloquear</strong> de arriba con la clave de acceso.</p>
    </section>

    <template v-else>

    <div class="herramientas">
      <input v-model="busqueda" type="search" placeholder="Buscar nombre, IP, modelo o usuario..." />
      <select v-model="filtroSitio" aria-label="Filtrar por subestación">
        <option value="">Todas las subestaciones</option>
        <option v-for="s in sitiosConEquipos" :key="s.alias" :value="s.alias">{{ s.nombre }} ({{ s.alias }})</option>
      </select>
    </div>

    <p v-if="error" class="error">{{ error }}</p>
    <p v-else-if="loading" class="status">Cargando...</p>
    <p v-else-if="!filtrados.length" class="status">Sin equipos.</p>

    <div v-else class="tabla-envoltura">
      <table>
        <thead>
          <tr>
            <th>Subestación</th>
            <th>Equipo</th>
            <th>Dirección IP</th>
            <th>Usuario</th>
            <th>Contraseña</th>
            <th>Loopback 0</th>
            <th>Loopback 1</th>
            <th>Modelo</th>
            <th>Acceso</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in filtrados" :key="e.id">
            <td class="sub" :title="e.subestacion">{{ e.sitio }}</td>
            <td class="nombre">{{ e.nombre }}</td>
            <td class="ip">{{ e.ip }}</td>
            <td>{{ e.usuario || '—' }}</td>
            <td class="clave">
              <template v-if="e.contrasena">
                <code>{{ visibles.has(e.id) ? e.contrasena : '••••••••' }}</code>
                <button type="button" class="ver" @click="alternarClave(e.id)">
                  {{ visibles.has(e.id) ? 'Ocultar' : 'Ver' }}
                </button>
              </template>
              <span v-else>—</span>
            </td>
            <td class="ip">{{ e.loopback1 || '—' }}</td>
            <td class="ip">{{ e.loopback2 || '—' }}</td>
            <td class="modelo">{{ e.modelo || '—' }}</td>
            <td>
              <button
                type="button"
                class="acceso"
                :class="e.acceso"
                :title="e.acceso === 'ssh' ? `Abrir consola SSH de ${e.nombre}` : `Abrir http://${e.ip} en otra pestaña`"
                @click="conectar(e)"
              >
                {{ e.acceso === 'ssh' ? '>_ SSH' : '🌐 Browser' }}
              </button>
            </td>
            <td class="acciones">
              <button type="button" class="enlace" @click="abrirEdicion(e)">Editar</button>
              <button type="button" class="enlace peligro" @click="borrar(e)">Borrar</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    </template>

    <!-- Alta / edición -->
    <div v-if="formulario" class="fondo" @click.self="cerrarFormulario">
      <form class="dialogo" @submit.prevent="guardar">
        <h2>{{ editandoId === null ? 'Agregar equipo' : 'Editar equipo' }}</h2>

        <div class="campos">
          <label class="ancho">
            Subestación
            <select v-model="formulario.sitioElegido" required>
              <option value="" disabled>Elige una subestación</option>
              <option v-for="s in subestaciones" :key="s.alias" :value="s.alias">{{ s.nombre }} ({{ s.alias }})</option>
              <option :value="NUEVA">+ Otra subestación…</option>
            </select>
          </label>

          <template v-if="formulario.sitioElegido === NUEVA">
            <label>
              Alias
              <input v-model="formulario.sitio" required maxlength="20" placeholder="BLM" />
            </label>
            <label>
              Nombre de la subestación
              <input v-model="formulario.subestacion" required maxlength="100" placeholder="BALAM" />
            </label>
          </template>

          <label class="ancho">
            Nombre del equipo
            <input v-model="formulario.nombre" required maxlength="100" placeholder="FOX5I5 BLM-NIZ-ZOT" />
          </label>

          <label>
            Dirección IP
            <input v-model="formulario.ip" required placeholder="10.28.85.2" inputmode="decimal" />
          </label>
          <label>
            Modelo
            <input v-model="formulario.modelo" maxlength="100" placeholder="FOX5I5" />
          </label>

          <label>
            Usuario
            <input v-model="formulario.usuario" maxlength="100" autocomplete="off" />
          </label>
          <label>
            Contraseña
            <span class="con-boton">
              <input
                v-model="formulario.contrasena"
                :type="verClaveFormulario ? 'text' : 'password'"
                maxlength="100"
                autocomplete="new-password"
              />
              <button type="button" class="ver" @click="verClaveFormulario = !verClaveFormulario">
                {{ verClaveFormulario ? 'Ocultar' : 'Ver' }}
              </button>
            </span>
          </label>

          <label>
            Loopback 0
            <input v-model="formulario.loopback1" maxlength="45" inputmode="decimal" />
          </label>
          <label>
            Loopback 1
            <input v-model="formulario.loopback2" maxlength="45" inputmode="decimal" />
          </label>

          <fieldset class="ancho">
            <legend>Acceso</legend>
            <label class="opcion"><input v-model="formulario.acceso" type="radio" value="ssh" /> SSH</label>
            <label class="opcion"><input v-model="formulario.acceso" type="radio" value="browser" /> Browser</label>
          </fieldset>

          <label class="ancho">
            Comentario
            <input v-model="formulario.comentario" maxlength="300" />
          </label>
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

    <TerminalSsh v-if="consola" :key="consola.nombre" :equipo="consola" @cerrar="consola = null" />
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

/* Tabla */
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

.nombre {
  font-weight: 600;
}

.ip {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-weight: 600;
  color: var(--color-heading);
}

.modelo {
  opacity: 0.75;
}

.clave code {
  display: inline-block;
  min-width: 5.5rem;
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
}

.ver {
  margin-left: 0.3rem;
  padding: 0.1rem 0.5rem;
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--cfe-green-dark);
  background: rgba(30, 130, 76, 0.12);
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

.acceso {
  padding: 0.2rem 0.6rem;
  font-size: 0.72rem;
  font-weight: 700;
  white-space: nowrap;
  border: 0;
  border-radius: 5px;
  cursor: pointer;
}

.acceso.ssh {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  color: #d7e2f0;
  background: #0b1220;
}

.acceso.browser {
  color: #214f86;
  background: rgba(47, 111, 181, 0.15);
}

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

/* Formulario */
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
  max-width: 36rem;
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

.campos label,
.campos fieldset {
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

.campos input:not([type='radio']),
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

.con-boton {
  display: flex;
  align-items: center;
}

.con-boton input {
  flex: 1;
  min-width: 0;
}

fieldset {
  flex-direction: row !important;
  align-items: center;
  gap: 1rem !important;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

legend {
  padding: 0 0.25rem;
}

.opcion {
  flex-direction: row !important;
  align-items: center;
  gap: 0.35rem !important;
  font-size: 0.85rem !important;
  font-weight: 500 !important;
  cursor: pointer;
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
