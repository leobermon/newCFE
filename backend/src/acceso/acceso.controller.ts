import { Body, Controller, HttpCode, Logger, Post, UnauthorizedException } from '@nestjs/common';
import { AccesoService } from './acceso.service.js';

@Controller('acceso')
export class AccesoController {
  private readonly logger = new Logger(AccesoController.name);

  constructor(private readonly acceso: AccesoService) {}

  /** Recibe la clave y, si es correcta, devuelve un permiso que dura 1 hora. */
  @Post('desbloquear')
  @HttpCode(200)
  async desbloquear(@Body() cuerpo: { clave?: unknown }) {
    if (!this.acceso.claveCorrecta(cuerpo?.clave)) {
      // Pequeña espera para frenar pruebas de clave una tras otra.
      await new Promise((r) => setTimeout(r, 1000));
      this.logger.warn('Intento de desbloqueo con clave incorrecta.');
      throw new UnauthorizedException('Clave incorrecta.');
    }
    return this.acceso.crearPermiso();
  }
}
