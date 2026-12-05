import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { SegmentoRedDto } from './segmento-red.dto.js';

/** Un segmento tal como se guarda en datos/segmentos-red.json. */
export interface SegmentoRed {
  id: number;
  sitio: string;
  subestacion: string;
  vlan: string;
  nombre: string;
  red: string;
  mascara: string;
  gateway: string;
  broadcast: string;
}

const aNumero = (ip: string) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);

/** Revisa que la máscara sea continua y que red, gateway y broadcast cuadren con ella. */
function revisarSegmento(s: Omit<SegmentoRed, 'id'>) {
  const mascara = aNumero(s.mascara);
  const host = 2 ** 32 - 1 - mascara;
  if ((host & (host + 1)) !== 0) throw new BadRequestException('La máscara no es válida (los 1 deben ir seguidos).');
  const red = aNumero(s.red);
  if (red % (host + 1) !== 0) throw new BadRequestException(`La red ${s.red} no es el inicio de un segmento con esa máscara.`);
  const broadcast = red + host;
  if (aNumero(s.broadcast) !== broadcast) throw new BadRequestException('El broadcast no corresponde a la red y la máscara.');
  const gateway = aNumero(s.gateway);
  if (gateway <= red || gateway >= broadcast) throw new BadRequestException('El gateway debe estar dentro del segmento.');
}

/**
 * Segmentos de red por subestación (Redes > Administrar segmentos). Se guardan en un archivo,
 * sin base de datos; se vuelve a leer en cada consulta, así que también se puede editar a mano.
 */
@Injectable()
export class RedesService implements OnModuleInit {
  private readonly logger = new Logger(RedesService.name);
  private escritura: Promise<unknown> = Promise.resolve();

  private get archivo() {
    return process.env.SEGMENTOS_RED_ARCHIVO ?? path.resolve(process.cwd(), '..', 'datos', 'segmentos-red.json');
  }

  onModuleInit() {
    this.logger.log(`Segmentos de red en ${this.archivo}`);
  }

  private async leer(): Promise<SegmentoRed[]> {
    try {
      const datos = JSON.parse(await fs.readFile(this.archivo, 'utf8')) as { segmentos?: SegmentoRed[] };
      return Array.isArray(datos.segmentos) ? datos.segmentos : [];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  private async guardar(segmentos: SegmentoRed[]) {
    await fs.mkdir(path.dirname(this.archivo), { recursive: true });
    const temporal = `${this.archivo}.tmp`;
    await fs.writeFile(temporal, JSON.stringify({ segmentos }, null, 2) + '\n', 'utf8');
    await fs.rename(temporal, this.archivo);
  }

  private cambiar<T>(cambio: (segmentos: SegmentoRed[]) => T): Promise<T> {
    const siguiente = this.escritura.then(async () => {
      const segmentos = await this.leer();
      const resultado = cambio(segmentos);
      await this.guardar(segmentos);
      return resultado;
    });
    this.escritura = siguiente.catch(() => undefined);
    return siguiente;
  }

  listar() {
    return this.leer();
  }

  crear(dto: SegmentoRedDto) {
    const datos = this.limpiar(dto);
    return this.cambiar((segmentos) => {
      const segmento: SegmentoRed = { id: segmentos.reduce((max, s) => Math.max(max, s.id), 0) + 1, ...datos };
      const ultimo = segmentos.findLastIndex((s) => s.sitio === segmento.sitio);
      segmentos.splice(ultimo < 0 ? segmentos.length : ultimo + 1, 0, segmento);
      return segmento;
    });
  }

  actualizar(id: number, dto: SegmentoRedDto) {
    const datos = this.limpiar(dto);
    return this.cambiar((segmentos) => {
      const i = segmentos.findIndex((s) => s.id === id);
      if (i < 0) throw new NotFoundException(`No existe el segmento ${id}.`);
      segmentos[i] = { id, ...datos };
      return segmentos[i];
    });
  }

  borrar(id: number) {
    return this.cambiar((segmentos) => {
      const i = segmentos.findIndex((s) => s.id === id);
      if (i < 0) throw new NotFoundException(`No existe el segmento ${id}.`);
      return segmentos.splice(i, 1)[0];
    });
  }

  private limpiar(dto: SegmentoRedDto): Omit<SegmentoRed, 'id'> {
    const datos = {
      sitio: dto.sitio.toUpperCase(),
      subestacion: (dto.subestacion ?? '').toUpperCase(),
      vlan: dto.vlan,
      nombre: dto.nombre.toUpperCase(),
      red: dto.red,
      mascara: dto.mascara,
      gateway: dto.gateway,
      broadcast: dto.broadcast,
    };
    revisarSegmento(datos);
    return datos;
  }
}
