import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AccesoGuard } from '../acceso/acceso.guard.js';
import { RedesService } from './redes.service.js';
import { SegmentoRedDto } from './segmento-red.dto.js';

@Controller('redes/segmentos')
export class RedesController {
  constructor(private readonly redesService: RedesService) {}

  @Get()
  listar() {
    return this.redesService.listar();
  }

  @Post()
  @UseGuards(AccesoGuard)
  crear(@Body() dto: SegmentoRedDto) {
    return this.redesService.crear(dto);
  }

  @Put(':id')
  @UseGuards(AccesoGuard)
  actualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: SegmentoRedDto) {
    return this.redesService.actualizar(id, dto);
  }

  @Delete(':id')
  @UseGuards(AccesoGuard)
  borrar(@Param('id', ParseIntPipe) id: number) {
    return this.redesService.borrar(id);
  }
}
