import { computed, reactive, ref } from 'vue'
import { api } from './api'

/**
 * Candado de Redes y Administrar equipos. Con la clave, el backend da un permiso que dura 1 hora;
 * mientras esté vigente se muestran las contraseñas, la consola SSH / browser y se pueden editar
 * equipos. Se guarda en este navegador, así que sirve en todas las pestañas hasta que vence.
 */
const LLAVE = 'acceso_redes'

function leer(): { permiso: string; expira: number } {
  try {
    const guardado = JSON.parse(localStorage.getItem(LLAVE) ?? 'null') as { permiso?: string; expira?: number } | null
    if (guardado?.permiso && guardado.expira && guardado.expira > Date.now())
      return { permiso: guardado.permiso, expira: guardado.expira }
  } catch {
    // Sin localStorage se arranca bloqueado.
  }
  return { permiso: '', expira: 0 }
}

const estado = reactive(leer())

// Reloj para la cuenta regresiva y para bloquear solo al vencer.
const ahora = ref(Date.now())
setInterval(() => (ahora.value = Date.now()), 15_000)

export const desbloqueado = computed(() => !!estado.permiso && estado.expira > ahora.value)

/** Minutos que le quedan al desbloqueo (para mostrarlo en el botón). */
export const minutosRestantes = computed(() =>
  desbloqueado.value ? Math.max(1, Math.ceil((estado.expira - ahora.value) / 60_000)) : 0,
)

/** Permiso vigente para mandarlo al backend (o '' si está bloqueado). */
export function permisoActual() {
  return estado.permiso && estado.expira > Date.now() ? estado.permiso : ''
}

function guardar() {
  try {
    if (estado.permiso) localStorage.setItem(LLAVE, JSON.stringify(estado))
    else localStorage.removeItem(LLAVE)
  } catch {
    // Sin localStorage solo dura mientras la página esté abierta.
  }
}

export async function desbloquear(clave: string) {
  const { data } = await api.post<{ permiso: string; expira: string }>('/acceso/desbloquear', { clave })
  estado.permiso = data.permiso
  estado.expira = new Date(data.expira).getTime()
  ahora.value = Date.now()
  guardar()
}

export function bloquear() {
  estado.permiso = ''
  estado.expira = 0
  guardar()
}

// Toda petición al backend lleva el permiso si está vigente.
api.interceptors.request.use((config) => {
  const permiso = permisoActual()
  if (permiso) config.headers.set('x-acceso', permiso)
  return config
})

// Si el backend ya no acepta el permiso (se reinició o venció), se bloquea la página.
api.interceptors.response.use(undefined, (error: { response?: { status?: number }; config?: { url?: string } }) => {
  if (error.response?.status === 401 && !error.config?.url?.includes('/acceso/')) bloquear()
  return Promise.reject(error)
})

// Otra pestaña desbloqueó o bloqueó: se sincroniza.
window.addEventListener('storage', (e) => {
  if (e.key !== LLAVE) return
  Object.assign(estado, leer())
  ahora.value = Date.now()
})
