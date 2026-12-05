import { Controller, Get, Logger, OnModuleInit, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AccesoService } from '../acceso/acceso.service.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/** Un equipo de la RDO (routers y switches con IPs de gestión 28.x) tal como está en datos/ip-rdo-gestion.json. */
export interface EquipoRdo {
  id: number;
  /** Alias de la subestación (sale de la columna SITIO sin el PE.: PE.BLM.RA01 -> BLM). */
  sitio: string;
  subestacion: string;
  nombre: string;
  tipo: 'router' | 'switch';
  /** IP 10.28 si la tiene (SSH directo); si no, se entra por la loopback pasando por el gateway. */
  ip: string;
  loopback0: string;
  loopback1: string;
  /** IE-4010 (switch), CGR-2010 o ASR-903 (router). */
  modelo: string;
  /** Equipos con loopback 28.x: usuario cferei. */
  usuario: string;
  contrasena: string;
}

/**
 * Equipos de la RDO para la tabla de Redes. Solo lectura: se cargaron de "RDO- 2025 REI.xlsx" y se
 * pueden corregir a mano en el archivo (se vuelve a leer en cada consulta). No entran a Estatus
 * equipos porque sus IPs no son 10.28 y no se les puede hacer ping.
 */
@Controller('redes/rdo')
export class RdoController implements OnModuleInit {
  private readonly logger = new Logger(RdoController.name);

  constructor(private readonly acceso: AccesoService) {}

  private get archivo() {
    return process.env.RDO_GESTION_ARCHIVO ?? path.resolve(process.cwd(), '..', 'datos', 'ip-rdo-gestion.json');
  }

  onModuleInit() {
    this.logger.log(`Equipos RDO en ${this.archivo}`);
  }

  @Get()
  async listar(@Req() peticion: Request): Promise<EquipoRdo[]> {
    try {
      const datos = JSON.parse(await fs.readFile(this.archivo, 'utf8')) as { equipos?: EquipoRdo[] };
      const equipos = Array.isArray(datos.equipos) ? datos.equipos : [];
      // Las contraseñas solo salen con la página desbloqueada.
      return this.acceso.desdePeticion(peticion) ? equipos : equipos.map((e) => ({ ...e, contrasena: '' }));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }
}
