import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { EquipoRedDto } from './equipo-red.dto.js';

/** Un equipo tal como se guarda en datos/equipos-red.json. */
export interface EquipoRed {
  id: number;
  /** Alias de la subestación; agrupa los equipos. */
  sitio: string;
  subestacion: string;
  nombre: string;
  ip: string;
  usuario: string;
  contrasena: string;
  loopback1: string;
  loopback2: string;
  modelo: string;
  acceso: 'ssh' | 'browser';
  comentario: string;
  version: string;
}

export interface EquipoEstatus {
  id: number;
  nombre: string;
  ip: string;
  ping: boolean;
  comentario: string;
  version: string;
}

export interface GrupoEstatus {
  subestacion: string;
  alias: string;
  equipos: EquipoEstatus[];
  total: number;
  pingOk: number;
}

/** Cada cuánto se vuelve a hacer ping a todos los equipos. */
const INTERVALO_MS = 60_000;
/** Tiempo máximo de espera por respuesta de cada equipo. */
const ESPERA_MS = 1_000;

/**
 * Un solo ping a la IP. Se busca "TTL=" en la salida porque en Windows `ping` termina sin error
 * aunque la respuesta sea "Host de destino inaccesible".
 */
function hacerPing(ip: string): Promise<boolean> {
  const args =
    process.platform === 'win32'
      ? ['-n', '1', '-w', String(ESPERA_MS), ip]
      : ['-c', '1', '-W', String(Math.ceil(ESPERA_MS / 1000)), ip];

  return new Promise((resolve) => {
    execFile('ping', args, { timeout: ESPERA_MS + 2_000, windowsHide: true }, (_error, stdout) => {
      resolve(/ttl=/i.test(String(stdout)));
    });
  });
}

@Injectable()
export class EstatusEquiposService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EstatusEquiposService.name);
  /** IP -> respondió o no en la última revisión. */
  private resultados = new Map<string, boolean>();
  private revisado: Date | null = null;
  private revision: Promise<void> | null = null;
  private temporizador: NodeJS.Timeout | null = null;
  /** Las escrituras al archivo van una detrás de otra para no pisarse. */
  private escritura: Promise<unknown> = Promise.resolve();

  /**
   * Archivo con la lista de equipos. Está fuera de git (tiene contraseñas) y se puede editar a mano;
   * se vuelve a leer en cada consulta, así que los cambios manuales se ven sin reiniciar.
   */
  private get archivo() {
    return process.env.EQUIPOS_RED_ARCHIVO ?? path.resolve(process.cwd(), '..', 'datos', 'equipos-red.json');
  }

  onModuleInit() {
    this.logger.log(`Equipos de red en ${this.archivo}`);
    void this.revisar();
    this.temporizador = setInterval(() => void this.revisar(), INTERVALO_MS);
  }

  onModuleDestroy() {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  // ---------- Archivo ----------

  private async leer(): Promise<EquipoRed[]> {
    try {
      const texto = await fs.readFile(this.archivo, 'utf8');
      const datos = JSON.parse(texto) as { equipos?: EquipoRed[] };
      return Array.isArray(datos.equipos) ? datos.equipos : [];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  /** Se escribe a un temporal y luego se renombra, para no dejar el archivo a medias si algo falla. */
  private async guardar(equipos: EquipoRed[]) {
    await fs.mkdir(path.dirname(this.archivo), { recursive: true });
    const temporal = `${this.archivo}.tmp`;
    await fs.writeFile(temporal, JSON.stringify({ equipos }, null, 2) + '\n', 'utf8');
    await fs.rename(temporal, this.archivo);
  }

  /** Lee, aplica el cambio y guarda, sin que dos cambios se crucen. */
  private cambiar<T>(cambio: (equipos: EquipoRed[]) => T): Promise<T> {
    const siguiente = this.escritura.then(async () => {
      const equipos = await this.leer();
      const resultado = cambio(equipos);
      await this.guardar(equipos);
      return resultado;
    });
    this.escritura = siguiente.catch(() => undefined);
    // Las IPs nuevas o cambiadas se revisan enseguida, sin esperar al siguiente minuto.
    // Si el cambio falló (p. ej. el equipo ya no existe) no se revisa nada; el error ya le llega a quien
    // lo pidió. Sin este segundo argumento el rechazo quedaba sin atender y tumbaba el backend.
    void siguiente.then(
      () => this.revisar(),
      () => undefined,
    );
    return siguiente;
  }

  // ---------- Administrar equipos ----------

  listar() {
    return this.leer();
  }

  crear(dto: EquipoRedDto) {
    return this.cambiar((equipos) => {
      const equipo: EquipoRed = {
        id: equipos.reduce((max, e) => Math.max(max, e.id), 0) + 1,
        ...this.limpiar(dto),
      };
      // Se pone al final de su subestación para que en Estatus equipos salga junto a los demás.
      const ultimo = equipos.findLastIndex((e) => e.sitio === equipo.sitio);
      equipos.splice(ultimo < 0 ? equipos.length : ultimo + 1, 0, equipo);
      return equipo;
    });
  }

  actualizar(id: number, dto: EquipoRedDto) {
    return this.cambiar((equipos) => {
      const i = equipos.findIndex((e) => e.id === id);
      if (i < 0) throw new NotFoundException(`No existe el equipo ${id}.`);
      equipos[i] = { id, ...this.limpiar(dto) };
      return equipos[i];
    });
  }

  borrar(id: number) {
    return this.cambiar((equipos) => {
      const i = equipos.findIndex((e) => e.id === id);
      if (i < 0) throw new NotFoundException(`No existe el equipo ${id}.`);
      const [borrado] = equipos.splice(i, 1);
      return borrado;
    });
  }

  private limpiar(dto: EquipoRedDto): Omit<EquipoRed, 'id'> {
    return {
      sitio: dto.sitio.toUpperCase(),
      subestacion: dto.subestacion.toUpperCase(),
      nombre: dto.nombre,
      ip: dto.ip,
      usuario: dto.usuario ?? '',
      contrasena: dto.contrasena ?? '',
      loopback1: dto.loopback1 ?? '',
      loopback2: dto.loopback2 ?? '',
      modelo: dto.modelo ?? '',
      acceso: dto.acceso,
      comentario: dto.comentario ?? '',
      version: dto.version ?? '',
    };
  }

  // ---------- Ping ----------

  /** Hace ping a todas las IPs a la vez. Si ya hay una revisión en curso, se reutiliza. */
  private revisar(): Promise<void> {
    this.revision ??= (async () => {
      try {
        const ips = [...new Set((await this.leer()).map((e) => e.ip))];
        const respuestas = await Promise.all(ips.map(hacerPing));
        this.resultados = new Map(ips.map((ip, i) => [ip, respuestas[i]]));
        this.revisado = new Date();
      } catch (e) {
        this.logger.error(`No se pudo revisar los equipos: ${String(e)}`);
      }
    })().finally(() => {
      this.revision = null;
    });
    return this.revision;
  }

  /** Botón "Actualizar ping": vuelve a hacer ping a todas las IPs ahora y devuelve el resultado nuevo. */
  async actualizarPing() {
    await this.revisar();
    return this.findAll();
  }

  async findAll() {
    // La primera vez se espera a que termine el primer ping para no mostrar todo "sin respuesta".
    if (!this.revisado) await this.revisar();

    const equipos = await this.leer();
    const grupos: GrupoEstatus[] = [];
    const porSitio = new Map<string, GrupoEstatus>();

    for (const e of equipos) {
      let grupo = porSitio.get(e.sitio);
      if (!grupo) {
        grupo = { subestacion: e.subestacion, alias: e.sitio, equipos: [], total: 0, pingOk: 0 };
        porSitio.set(e.sitio, grupo);
        grupos.push(grupo);
      }
      const ping = this.resultados.get(e.ip) ?? false;
      grupo.equipos.push({ id: e.id, nombre: e.nombre, ip: e.ip, ping, comentario: e.comentario, version: e.version });
      grupo.total++;
      if (ping) grupo.pingOk++;
    }

    return {
      grupos,
      totales: {
        total: equipos.length,
        pingOk: grupos.reduce((n, g) => n + g.pingOk, 0),
      },
      revisado: this.revisado?.toISOString() ?? null,
    };
  }
}
