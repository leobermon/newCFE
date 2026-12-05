import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Cuánto dura el desbloqueo. */
export const DURACION_MS = 60 * 60 * 1000;

/** Encabezado con el que la página manda el permiso. */
export const ENCABEZADO = 'x-acceso';

/**
 * "Candado" de Redes y Administrar equipos: con la clave (REDES_CLAVE en backend/.env) se obtiene un
 * permiso que dura 1 hora. Sin permiso el backend no manda contraseñas, no deja editar equipos ni
 * abrir la consola SSH. El permiso va firmado con un secreto que cambia cada vez que arranca el
 * backend (al reiniciarlo, todos tienen que volver a desbloquear).
 */
@Injectable()
export class AccesoService implements OnModuleInit {
  private readonly logger = new Logger(AccesoService.name);
  private readonly secreto = randomBytes(32);

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    if (!this.clave) this.logger.warn('Falta REDES_CLAVE en backend/.env: nadie podrá desbloquear contraseñas ni consola.');
  }

  private get clave() {
    return this.config.get<string>('REDES_CLAVE') ?? '';
  }

  claveCorrecta(recibida: unknown): boolean {
    const esperada = this.clave;
    if (!esperada || typeof recibida !== 'string') return false;
    const a = Buffer.from(recibida);
    const b = Buffer.from(esperada);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private firma(expira: number) {
    return createHmac('sha256', this.secreto).update(String(expira)).digest('base64url');
  }

  crearPermiso() {
    const expira = Date.now() + DURACION_MS;
    return { permiso: `${expira}.${this.firma(expira)}`, expira: new Date(expira).toISOString() };
  }

  /** ¿El permiso es auténtico y no ha vencido? */
  valido(permiso: unknown): boolean {
    if (typeof permiso !== 'string') return false;
    const [texto, firma] = permiso.split('.');
    const expira = Number(texto);
    if (!Number.isFinite(expira) || expira < Date.now() || !firma) return false;
    const a = Buffer.from(firma);
    const b = Buffer.from(this.firma(expira));
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Permiso que viene en el encabezado de una petición. */
  desdePeticion(peticion: { headers: Record<string, string | string[] | undefined> }) {
    const valor = peticion.headers[ENCABEZADO];
    return this.valido(Array.isArray(valor) ? valor[0] : valor);
  }
}
