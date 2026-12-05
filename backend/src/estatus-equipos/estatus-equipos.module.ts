import { Module } from '@nestjs/common';
import { EstatusEquiposService } from './estatus-equipos.service.js';
import { EstatusEquiposController } from './estatus-equipos.controller.js';

@Module({
  controllers: [EstatusEquiposController],
  providers: [EstatusEquiposService],
})
export class EstatusEquiposModule {}
