<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import CandadoAcceso from '@/components/CandadoAcceso.vue'
import TerminalSsh from '@/components/TerminalSsh.vue'
import { desbloqueado } from '@/services/acceso'
import { equiposRedApi, rdoApi, segmentosRedApi, subestacionesApi } from '@/services/api'
import { TIPOS, prefijoDe, redesInventario, type DispositivoRed, type RedSubestacion } from '@/data/redes'

const redes = ref<RedSubestacion[]>([])
const loading = ref(true)
const errorDatos = ref('')
const busqueda = ref('')
const abiertas = reactive(new Set<string>())

const filtradas = computed(() => {
  const q = busqueda.value.trim().toLowerCase()
  if (!q) return redes.value
  return redes.value.filter(
    (r) =>
      r.alias.toLowerCase().includes(q) ||
      r.nombre.toLowerCase().includes(q) ||
      r.segmentos.some(
        (s) =>
          s.vlan.includes(q) ||
          s.nombre.toLowerCase().includes(q) ||
          s.red.includes(q) ||
          s.gateway.includes(q) ||
          s.broadcast.includes(q),
      ) ||
      r.dispositivos.some(
        (d) =>
          d.ip.includes(q) || d.loopback0.includes(q) || d.loopback1.includes(q) || d.nombre.toLowerCase().includes(q),
      ),
  )
})

const totales = computed(() => ({
  subestaciones: redes.value.length,
  segmentos: redes.value.reduce((n, r) => n + r.segmentos.length, 0),
  equipos: redes.value.reduce((n, r) => n + r.dispositivos.length, 0),
}))

/** Cada VLAN lleva su color para reconocerla de un vistazo. */
function claseVlan(vlan: string) {
  return ['330', '360', '320', '485', '480', '950', '980'].includes(vlan) ? `vlan-${vlan}` : 'vlan-otra'
}

// Consola SSH: se abre una terminal en la página para el equipo elegido.
const consola = ref<{ nombre: string; ip: string; usuario: string; contrasena: string; salto?: boolean } | null>(null)

/**
 * A qué loopback se brinca por el gateway cuando el equipo NO tiene IP: routers a la loopback 0 (28.0.x),
 * switches a la loopback 1 (28.1.x). Con IP, el SSH va directo a esa IP y esto devuelve ''.
 */
function loopbackSalto(d: DispositivoRed) {
  if (d.ip) return ''
  if (d.tipo === 'router' && /^28\.0\./.test(d.loopback0)) return d.loopback0
  if (d.tipo === 'switch' && /^28\.1\./.test(d.loopback1)) return d.loopback1
  return ''
}

function abrirConsola(d: DispositivoRed) {
  const loopback = loopbackSalto(d)
  consola.value = loopback
    ? { nombre: d.nombre, ip: loopback, usuario: d.usuario, contrasena: d.contrasena, salto: true }
    : { nombre: d.nombre, ip: d.ip, usuario: d.usuario, contrasena: d.contrasena }
}

// Las contraseñas se muestran ocultas; "Ver" la descubre solo en esa fila.
const visibles = reactive(new Set<string>())
const clave = (r: RedSubestacion, d: DispositivoRed) => `${r.alias}|${d.nombre}`

// TEMPORAL: casilla para marcar los equipos a los que ya se pudo entrar por SSH. Se guarda en este
// navegador (localStorage). Cuando ya se haya probado todo, se borra este bloque y la columna "Probado".
const PROBADOS_KEY = 'redes_ssh_probados'
const probados = reactive(
  new Set<string>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(PROBADOS_KEY) ?? '[]') as string[]
      } catch {
        return []
      }
    })(),
  ),
)

function alternarProbado(r: RedSubestacion, d: DispositivoRed) {
  const k = clave(r, d)
  if (probados.has(k)) probados.delete(k)
  else probados.add(k)
  try {
    localStorage.setItem(PROBADOS_KEY, JSON.stringify([...probados]))
  } catch {
    // Sin localStorage solo dura mientras la página esté abierta.
  }
}

const totalProbados = computed(() =>
  redes.value.reduce((n, r) => n + r.dispositivos.filter((d) => probados.has(clave(r, d))).length, 0),
)

function alternarClave(r: RedSubestacion, d: DispositivoRed) {
  const k = clave(r, d)
  if (visibles.has(k)) visibles.delete(k)
  else visibles.add(k)
}

function alternar(alias: string) {
  if (abiertas.has(alias)) abiertas.delete(alias)
  else abiertas.add(alias)
}

const todasAbiertas = computed(() => filtradas.value.length > 0 && filtradas.value.every((r) => abiertas.has(r.alias)))

function alternarTodas() {
  if (todasAbiertas.value) filtradas.value.forEach((r) => abiertas.delete(r.alias))
  else filtradas.value.forEach((r) => abiertas.add(r.alias))
}

// Segmentos y equipos salen de los archivos del backend; de la base solo se toma el nombre largo
// de cada subestación (si no responde, la página se muestra sin esos nombres).
// Los equipos (solo routers, switches y APs) salen del archivo de Estatus equipos.
async function cargar() {
  const [subs, equipos, segmentos, rdo] = await Promise.allSettled([
    subestacionesApi.list(),
    equiposRedApi.list(),
    segmentosRedApi.list(),
    rdoApi.list(),
  ])
  const nombres: Record<string, string> = {}
  if (subs.status === 'fulfilled') for (const s of subs.value) if (s.alias && s.nombre) nombres[s.alias] = s.nombre
  if (equipos.status === 'rejected' || segmentos.status === 'rejected' || rdo.status === 'rejected')
    errorDatos.value = 'No se pudieron leer los segmentos o los equipos; ¿está corriendo el backend?'
  redes.value = redesInventario(
    nombres,
    equipos.status === 'fulfilled' ? equipos.value : [],
    segmentos.status === 'fulfilled' ? segmentos.value : [],
    rdo.status === 'fulfilled' ? rdo.value : [],
  )
  loading.value = false
}

onMounted(cargar)
// Al desbloquear (o bloquear) se vuelve a pedir la lista: las contraseñas solo llegan desbloqueado.
watch(desbloqueado, () => {
  visibles.clear()
  consola.value = null
  void cargar()
})
</script>

<template>
  <main class="redes">
    <!-- Todo en una sola línea: título, totales, buscador y acciones. -->
    <header class="barra">
      <h1>Redes</h1>
      <span v-if="!loading" class="resumen" aria-label="Totales">
        <span class="dato" title="Subestaciones"><strong>{{ totales.subestaciones }}</strong> subest.</span>
        <span class="dato" title="Segmentos de red"><strong>{{ totales.segmentos }}</strong> segmentos</span>
        <span class="dato" title="Routers, switches y APs"><strong>{{ totales.equipos }}</strong> equipos</span>
        <span class="dato probados" title="Equipos marcados como probados (temporal)"><strong>{{ totalProbados }}</strong> probados</span>
      </span>
      <input v-model="busqueda" type="search" placeholder="Buscar subestación, VLAN, IP o equipo..." />
      <button type="button" class="enlace" @click="alternarTodas">
        {{ todasAbiertas ? 'Contraer todas' : 'Expandir todas' }}
      </button>
      <RouterLink v-if="desbloqueado" :to="{ name: 'administrar-segmentos' }" class="administrar">Administrar segmentos</RouterLink>
      <span v-else class="administrar bloqueado-btn" title="Desbloquea para administrar segmentos">🔒 Administrar segmentos</span>
      <CandadoAcceso />
    </header>

    <p v-if="loading" class="status">Cargando...</p>

    <template v-else>
      <p v-if="errorDatos" class="aviso">{{ errorDatos }}</p>

      <p v-if="!filtradas.length" class="status">Sin resultados.</p>

      <ul class="lista">
        <li v-for="r in filtradas" :key="r.alias" class="tarjeta" :class="{ abierta: abiertas.has(r.alias) }">
          <button
            type="button"
            class="cabecera"
            :aria-expanded="abiertas.has(r.alias)"
            @click="alternar(r.alias)"
          >
            <span class="flecha" aria-hidden="true">›</span>
            <span class="alias">{{ r.alias }}</span>
            <span class="nombre">{{ r.nombre }}</span>
            <span class="conteos">
              <span v-for="(s, i) in r.segmentos" :key="i" class="chip" :class="claseVlan(s.vlan)" :title="s.nombre">
                {{ s.vlan }}
              </span>
            </span>
            <span class="cuantos">{{ r.segmentos.length }} {{ r.segmentos.length === 1 ? 'segmento' : 'segmentos' }}</span>
          </button>

          <div v-if="abiertas.has(r.alias)" class="detalle">
            <h2>Segmentos de red</h2>
            <p v-if="!r.segmentos.length" class="sin-equipos">Sin segmentos registrados.</p>
            <div v-else class="tabla-envoltura">
              <table>
                <thead>
                  <tr>
                    <th>VLAN</th>
                    <th>Uso</th>
                    <th>Red</th>
                    <th>Máscara</th>
                    <th>Gateway</th>
                    <th>Broadcast</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(s, i) in r.segmentos" :key="i">
                    <td>
                      <span class="chip" :class="claseVlan(s.vlan)">{{ s.vlan }}</span>
                    </td>
                    <td class="uso">{{ s.nombre }}</td>
                    <td class="ip">{{ s.red }}/{{ prefijoDe(s.mascara) }}</td>
                    <td class="ip">{{ s.mascara }}</td>
                    <td class="ip">{{ s.gateway }}</td>
                    <td class="ip">{{ s.broadcast }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h2>Equipos</h2>
            <p v-if="!r.dispositivos.length" class="sin-equipos">Sin equipos registrados.</p>
            <template v-else>
            <div class="tabla-envoltura">
              <table>
                <thead>
                  <tr>
                    <th class="probado" title="Temporal: marca los equipos a los que ya pudiste entrar">Probado</th>
                    <th>Tipo</th>
                    <th>Equipo</th>
                    <th>Dirección IP</th>
                    <th>Loopback 0</th>
                    <th>Loopback 1</th>
                    <th>Modelo</th>
                    <th>Usuario</th>
                    <th>Contraseña</th>
                    <th>Consola</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="d in r.dispositivos" :key="d.ip + d.nombre" :class="{ ok: probados.has(clave(r, d)) }">
                    <td class="probado">
                      <input
                        type="checkbox"
                        :checked="probados.has(clave(r, d))"
                        :aria-label="`Ya pude entrar a ${d.nombre}`"
                        @change="alternarProbado(r, d)"
                      />
                    </td>
                    <td>
                      <span class="chip" :class="`tipo-${d.tipo}`">{{ TIPOS[d.tipo].singular }}</span>
                    </td>
                    <td class="equipo">{{ d.nombre }}</td>
                    <td class="ip">{{ d.ip || '—' }}</td>
                    <td class="ip">{{ d.loopback0 || '—' }}</td>
                    <td class="ip">{{ d.loopback1 || '—' }}</td>
                    <td class="modelo">{{ d.modelo || '—' }}</td>
                    <td class="usuario">{{ d.usuario || '—' }}</td>
                    <td v-if="!desbloqueado && d.usuario" class="bloqueado" title="Desbloquea para ver la contraseña">🔒</td>
                    <td v-else-if="!d.contrasena">—</td>
                    <td v-else class="clave">
                      <code>{{ visibles.has(clave(r, d)) ? d.contrasena : '••••••••' }}</code>
                      <button
                        type="button"
                        class="ver"
                        :aria-label="visibles.has(clave(r, d)) ? 'Ocultar contraseña' : 'Ver contraseña'"
                        @click="alternarClave(r, d)"
                      >
                        {{ visibles.has(clave(r, d)) ? 'Ocultar' : 'Ver' }}
                      </button>
                    </td>
                    <!-- Consola: el browser (APs) se ve siempre; el SSH solo con la página desbloqueada. -->
                    <td v-if="!d.ip && !loopbackSalto(d)">—</td>
                    <td v-else-if="d.acceso === 'browser'">
                      <a
                        class="browser"
                        :href="`http://${d.ip}`"
                        target="_blank"
                        rel="noopener noreferrer"
                        :title="`Abrir http://${d.ip} en otra pestaña`"
                        >🌐 Browser</a
                      >
                    </td>
                    <td v-else-if="!desbloqueado" class="bloqueado" title="Desbloquea para usar la consola">🔒</td>
                    <td v-else>
                      <button type="button" class="ssh" :title="loopbackSalto(d) ? `SSH a ${loopbackSalto(d)} pasando por el gateway` : `Abrir consola SSH de ${d.nombre}`" @click="abrirConsola(d)">
                        &gt;_ SSH
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            </template>
          </div>
        </li>
      </ul>
    </template>

    <TerminalSsh v-if="consola" :key="consola.nombre" :equipo="consola" @cerrar="consola = null" />
  </main>
</template>

<style scoped>
.redes {
  max-width: 68rem;
  margin: 0 auto;
  padding: 1.5rem;
}

.barra {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

h1 {
  flex-shrink: 0;
  font-size: 1.05rem;
  color: var(--color-heading);
}

.aviso {
  margin-bottom: 0.75rem;
  color: #c0392b;
}

.sin-equipos {
  margin: 0.25rem 0 0;
  font-size: 0.82rem;
  opacity: 0.6;
}

.equipo {
  white-space: nowrap;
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

.status {
  text-align: center;
  opacity: 0.7;
}

/* Totales (pequeños, dentro de la barra) */
.resumen {
  display: flex;
  gap: 0.3rem;
  flex-shrink: 0;
}

.dato {
  padding: 0.15rem 0.5rem;
  font-size: 0.72rem;
  white-space: nowrap;
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 999px;
}

.dato strong {
  color: var(--color-heading);
}

/* Búsqueda */
.barra input {
  flex: 1;
  min-width: 10rem;
  padding: 0.3rem 0.6rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-background-soft);
  color: var(--color-text);
  font-size: 0.8rem;
}

.barra input:focus {
  outline: 2px solid var(--cfe-green);
  outline-offset: 1px;
}

.enlace {
  flex-shrink: 0;
  padding: 0.3rem 0.4rem;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--cfe-green-dark);
  background: none;
  border: 0;
  cursor: pointer;
}

.enlace:hover {
  text-decoration: underline;
}

/* Lista */
.lista {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  list-style: none;
  padding: 0;
  margin: 0;
}

.tarjeta {
  background: var(--color-background-soft);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  overflow: hidden;
}

.cabecera {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  width: 100%;
  padding: 0.6rem 0.85rem;
  text-align: left;
  color: var(--color-text);
  background: none;
  border: 0;
  cursor: pointer;
}

.cabecera:hover {
  background: rgba(30, 130, 76, 0.06);
}

.flecha {
  flex-shrink: 0;
  width: 0.8rem;
  font-size: 1.2rem;
  line-height: 1;
  color: var(--cfe-green-dark);
  transition: transform 0.15s;
}

.abierta .flecha {
  transform: rotate(90deg);
}

.alias {
  flex-shrink: 0;
  min-width: 3.2rem;
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-heading);
}

.nombre {
  flex: 1;
  min-width: 0;
  font-size: 0.85rem;
  opacity: 0.65;
}

.cuantos {
  flex-shrink: 0;
  min-width: 6.5rem;
  text-align: right;
  font-size: 0.8rem;
  font-weight: 600;
  opacity: 0.7;
}

.conteos {
  display: flex;
  flex-shrink: 0;
  gap: 0.25rem;
}

.chip {
  display: inline-block;
  padding: 0.1rem 0.5rem;
  font-size: 0.7rem;
  font-weight: 700;
  white-space: nowrap;
  border-radius: 999px;
}

.chip.tipo-router {
  color: #14683c;
  background: rgba(30, 130, 76, 0.15);
}

.chip.tipo-switch {
  color: #214f86;
  background: rgba(47, 111, 181, 0.15);
}

.chip.tipo-ap {
  color: #9a560d;
  background: rgba(217, 130, 43, 0.18);
}

/* Un color por VLAN */
.chip.vlan-330 {
  color: #14683c;
  background: rgba(30, 130, 76, 0.15);
}

.chip.vlan-320 {
  color: #5b3a8c;
  background: rgba(111, 66, 193, 0.15);
}

.chip.vlan-360 {
  color: #9a560d;
  background: rgba(217, 130, 43, 0.18);
}

.chip.vlan-480,
.chip.vlan-485 {
  color: #214f86;
  background: rgba(47, 111, 181, 0.15);
}

.chip.vlan-950,
.chip.vlan-980 {
  color: #8c2f3a;
  background: rgba(192, 57, 43, 0.14);
}

.chip.vlan-otra {
  color: var(--color-heading);
  background: var(--color-border);
}

/* Detalle */
.detalle {
  padding: 0.25rem 1rem 1rem 2.4rem;
  border-top: 1px solid var(--color-border);
}

.detalle h2 {
  margin: 0.9rem 0 0.3rem;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--cfe-green-dark);
}

.uso {
  font-weight: 600;
  white-space: nowrap;
}

.tabla-envoltura {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

th {
  padding: 0.35rem 0.6rem;
  text-align: left;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  opacity: 0.65;
  border-bottom: 1px solid var(--color-border);
}

td {
  padding: 0.4rem 0.6rem;
  border-bottom: 1px solid var(--color-border);
}

tbody tr:last-child td {
  border-bottom: 0;
}

.ip {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-weight: 600;
  color: var(--color-heading);
}

.modelo {
  opacity: 0.7;
  white-space: nowrap;
}

.usuario {
  font-weight: 600;
}

.clave {
  white-space: nowrap;
}

.clave code {
  display: inline-block;
  min-width: 5.5rem;
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 0.82rem;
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

.ver:hover {
  background: rgba(30, 130, 76, 0.22);
}

td.ip {
  white-space: nowrap;
}

.ssh {
  padding: 0.2rem 0.6rem;
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 0.74rem;
  font-weight: 700;
  white-space: nowrap;
  color: #d7e2f0;
  background: #0b1220;
  border: 0;
  border-radius: 5px;
  cursor: pointer;
}

.ssh:hover {
  background: #1b2c4d;
}

.browser {
  display: inline-block;
  padding: 0.2rem 0.6rem;
  font-size: 0.74rem;
  font-weight: 700;
  white-space: nowrap;
  color: #214f86;
  text-decoration: none;
  background: rgba(47, 111, 181, 0.14);
  border-radius: 5px;
}

.browser:hover {
  background: rgba(47, 111, 181, 0.24);
}

@media (max-width: 860px) {
  .barra {
    flex-wrap: wrap;
  }

  .barra input {
    order: 5;
    flex-basis: 100%;
  }

  .conteos {
    display: none;
  }
}

@media (max-width: 600px) {

  .nombre {
    display: none;
  }

  .cuantos {
    margin-left: auto;
  }

  .detalle {
    padding-left: 1rem;
  }
}

/* TEMPORAL: columna "Probado" */
td.probado,
th.probado {
  width: 1%;
  text-align: center;
}

td.probado input {
  width: 1rem;
  height: 1rem;
  accent-color: var(--cfe-green);
  cursor: pointer;
}

tr.ok td {
  background: rgba(30, 130, 76, 0.08);
}

.dato.probados strong {
  color: #1e824c;
}

td.bloqueado {
  font-size: 0.8rem;
  opacity: 0.55;
}

.administrar.bloqueado-btn {
  cursor: not-allowed;
  opacity: 0.55;
}

.administrar.bloqueado-btn:hover {
  background: rgba(30, 130, 76, 0.1);
}
</style>
