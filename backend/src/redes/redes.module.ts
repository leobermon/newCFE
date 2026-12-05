import { Module } from '@nestjs/common';
import { RdoController } from './rdo.controller.js';
import { RedesController } from './redes.controller.js';
import { RedesService } from './redes.service.js';

@Module({
  controllers: [RedesController, RdoController],
  providers: [RedesService],
})
export class RedesModule {}
