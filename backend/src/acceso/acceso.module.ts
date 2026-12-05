import { Global, Module } from '@nestjs/common';
import { AccesoController } from './acceso.controller.js';
import { AccesoGuard } from './acceso.guard.js';
import { AccesoService } from './acceso.service.js';

/** Global: Redes, Estatus equipos y la terminal usan el mismo candado. */
@Global()
@Module({
  controllers: [AccesoController],
  providers: [AccesoService, AccesoGuard],
  exports: [AccesoService, AccesoGuard],
})
export class AccesoModule {}
