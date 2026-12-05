import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AccesoService } from './acceso.service.js';

/** Bloquea la ruta si la página no está desbloqueada (permiso de 1 hora vigente). */
@Injectable()
export class AccesoGuard implements CanActivate {
  constructor(private readonly acceso: AccesoService) {}

  canActivate(contexto: ExecutionContext): boolean {
    if (this.acceso.desdePeticion(contexto.switchToHttp().getRequest())) return true;
    throw new UnauthorizedException('Desbloquea con la clave para hacer esto.');
  }
}
