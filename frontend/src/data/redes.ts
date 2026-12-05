// Redes por subestación.
// Los segmentos se guardan en datos/segmentos-red.json (Redes > Administrar segmentos). Se cargaron
// de la hoja "Inventario" de "Control de Redes 15.xlsm": CDCAKD quedó como AKD y CDCAUC dentro de AUC;
// KNT-STAT y LEO-STAT van aparte aunque hoy compartan el segmento 485 (pendiente de corregir).
// Los equipos son los routers, switches y APs de datos/equipos-red.json (Estatus equipos) más los de
// la RDO en datos/ip-rdo-gestion.json (de "RDO- 2025 REI.xlsx"; PE.CDCNIZ cuenta como NIZ).

export type TipoDispositivo = 'router' | 'switch' | 'ap'

export interface DispositivoRed {
  tipo: TipoDispositivo
  nombre: string
  ip: string
  modelo: string
  /** Solo routers y switches; los APs no tienen loopback (vacío). */
  loopback0: string
  loopback1: string
  usuario: string
  contrasena: string
  /** Cómo se entra: consola SSH (por defecto) o página web (los Access Points). */
  acceso?: 'ssh' | 'browser'
}

export interface SegmentoRed {
  /** Número de VLAN, p. ej. "330". */
  vlan: string
  /** Uso del segmento, p. ej. "INTRANET". */
  nombre: string
  red: string
  mascara: string
  gateway: string
  broadcast: string
}

export interface RedSubestacion {
  alias: string
  nombre: string
  segmentos: SegmentoRed[]
  dispositivos: DispositivoRed[]
}

export const TIPOS: Record<TipoDispositivo, { singular: string; plural: string }> = {
  router: { singular: 'Router', plural: 'Routers' },
  switch: { singular: 'Switch', plural: 'Switches' },
  ap: { singular: 'Access Point', plural: 'Access Points' },
}

/** 255.255.255.192 -> 26 */
export function prefijoDe(mascara: string): number {
  return mascara
    .split('.')
    .map(Number)
    .reduce((bits, o) => bits + (o.toString(2).match(/1/g)?.length ?? 0), 0)
}


/** Qué cuenta como router, switch o AP según el modelo del equipo (archivo de Estatus equipos). */
const MODELOS: [RegExp, TipoDispositivo][] = [
  [/^(CGR|ASR|ISR)\b|ROUTER/i, 'router'],
  [/^(2520|3560|IE-?\d+|WS-|C\d{4})\b|SWITCH|^SW\b/i, 'switch'],
  [/^AP\b|ACCESS POINT|AIR-/i, 'ap'],
]

export function tipoDe(modelo: string): TipoDispositivo | null {
  return MODELOS.find(([re]) => re.test(modelo.trim()))?.[1] ?? null
}

/** Segmento tal como viene de datos/segmentos-red.json. */
export interface SegmentoArchivo extends SegmentoRed {
  sitio: string
  subestacion: string
}

/** Equipo tal como viene de datos/equipos-red.json (Estatus equipos > Administrar equipos). */
export interface EquipoArchivo {
  sitio: string
  subestacion: string
  nombre: string
  ip: string
  usuario: string
  contrasena: string
  loopback1: string
  loopback2: string
  modelo: string
  acceso?: 'ssh' | 'browser'
}

/** Router o switch de la RDO, tal como viene de datos/ip-rdo-gestion.json (sin IP de gestión 10.28). */
export interface EquipoRdoArchivo {
  sitio: string
  subestacion: string
  nombre: string
  tipo: 'router' | 'switch'
  loopback0: string
  loopback1: string
  /** IP 10.28 si la tiene (SSH directo); si no, se entra por la loopback. */
  ip?: string
  /** IE-4010 (switch), CGR-2010 o ASR-903 (router). */
  modelo?: string
  usuario?: string
  contrasena?: string
}

/**
 * Arma la lista de redes con los segmentos y equipos de los archivos. Los equipos son solo los routers, switches y APs del archivo de
 * Estatus equipos; una subestación con equipos pero sin segmentos en el Inventario también sale.
 * `nombres` (alias -> nombre largo) viene de la base cuando existe.
 */
export function redesInventario(
  nombres: Record<string, string> = {},
  equipos: EquipoArchivo[] = [],
  segmentos: SegmentoArchivo[] = [],
  rdo: EquipoRdoArchivo[] = [],
): RedSubestacion[] {
  const segmentosPorSitio = new Map<string, SegmentoRed[]>()
  for (const s of segmentos) {
    if (!nombres[s.sitio] && s.subestacion) nombres = { ...nombres, [s.sitio]: s.subestacion }
    const { vlan, nombre, red, mascara, gateway, broadcast } = s
    segmentosPorSitio.set(s.sitio, [...(segmentosPorSitio.get(s.sitio) ?? []), { vlan, nombre, red, mascara, gateway, broadcast }])
  }
  const porSitio = new Map<string, DispositivoRed[]>()
  for (const e of equipos) {
    // Si no tiene modelo se intenta por el nombre (p. ej. "SW LABORATORIO").
    const tipo = tipoDe(e.modelo) ?? tipoDe(e.nombre)
    if (!tipo) continue
    if (!nombres[e.sitio] && e.subestacion) nombres = { ...nombres, [e.sitio]: e.subestacion }
    const lista = porSitio.get(e.sitio) ?? []
    lista.push({
      tipo,
      nombre: e.nombre,
      ip: e.ip,
      modelo: e.modelo,
      // En el archivo de Estatus equipos los campos se llaman loopback1/loopback2 (en pantalla: Loopback 0 y 1).
      loopback0: e.loopback1,
      loopback1: e.loopback2,
      usuario: e.usuario,
      contrasena: e.contrasena,
      acceso: e.acceso,
    })
    porSitio.set(e.sitio, lista)
  }
  // Equipos de la RDO: si ya hay uno con alguna loopback igual, se le completan los datos; si no, se agrega.
  for (const e of rdo) {
    if (!nombres[e.sitio] && e.subestacion) nombres = { ...nombres, [e.sitio]: e.subestacion }
    const lista = porSitio.get(e.sitio) ?? []
    const loops = [e.loopback0, e.loopback1].filter(Boolean)
    // Mismo equipo: comparte alguna loopback o la misma IP 10.28.
    const igual = lista.find(
      (d) => [d.loopback0, d.loopback1].some((l) => l && loops.includes(l)) || (!!e.ip && d.ip === e.ip),
    )
    if (igual) {
      igual.loopback0 ||= e.loopback0
      igual.loopback1 ||= e.loopback1
      igual.modelo ||= e.modelo ?? ''
      if (!igual.usuario) {
        igual.usuario = e.usuario ?? ''
        igual.contrasena = e.contrasena ?? ''
      }
      if (!igual.nombre.includes(e.nombre)) igual.nombre = `${igual.nombre} (${e.nombre})`
    } else {
      lista.push({ tipo: e.tipo, nombre: e.nombre, ip: e.ip ?? '', modelo: e.modelo ?? '', loopback0: e.loopback0, loopback1: e.loopback1, usuario: e.usuario ?? '', contrasena: e.contrasena ?? '' })
    }
    porSitio.set(e.sitio, lista)
  }
  const orden: Record<TipoDispositivo, number> = { router: 0, switch: 1, ap: 2 }
  const alias = new Set([...segmentosPorSitio.keys(), ...porSitio.keys()])
  return [...alias]
    .map((a) => ({
      alias: a,
      nombre: nombres[a] ?? '',
      segmentos: segmentosPorSitio.get(a) ?? [],
      dispositivos: (porSitio.get(a) ?? []).sort((x, y) => orden[x.tipo] - orden[y.tipo] || x.nombre.localeCompare(y.nombre, 'es')),
    }))
    .sort((x, y) => x.alias.localeCompare(y.alias, 'es'))
}
