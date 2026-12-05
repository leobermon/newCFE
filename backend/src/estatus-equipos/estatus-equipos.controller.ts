import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AccesoGuard } from '../acceso/acceso.guard.js';
import { AccesoService } from '../acceso/acceso.service.js';
import { EquipoRedDto } from './equipo-red.dto.js';
import { EstatusEquiposService } from './estatus-equipos.service.js';

@Controller('estatus-equipos')
export class EstatusEquiposController {
  constructor(
    private readonly estatusEquiposService: EstatusEquiposService,
    private readonly acceso: AccesoService,
  ) {}

  /** Equipos agrupados por subestación con el resultado del último ping. */
  @Get()
  findAll() {
    return this.estatusEquiposService.findAll();
  }

  /** Hace ping de nuevo a todos los equipos en ese momento (botón "Actualizar ping"). */
  @Post('ping')
  actualizarPing() {
    return this.estatusEquiposService.actualizarPing();
  }

  // ---------- Administrar equipos ----------

  /** Sin desbloquear se manda la lista sin contraseñas (Redes la usa para mostrar los equipos). */
  @Get('equipos')
  async listar(@Req() peticion: Request) {
    const equipos = await this.estatusEquiposService.listar();
    return this.acceso.desdePeticion(peticion) ? equipos : equipos.map((e) => ({ ...e, contrasena: '' }));
  }

  @Post('equipos')
  @UseGuards(AccesoGuard)
  crear(@Body() dto: EquipoRedDto) {
    return this.estatusEquiposService.crear(dto);
  }

  @Put('equipos/:id')
  @UseGuards(AccesoGuard)
  actualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: EquipoRedDto) {
    return this.estatusEquiposService.actualizar(id, dto);
  }

  @Delete('equipos/:id')
  @UseGuards(AccesoGuard)
  borrar(@Param('id', ParseIntPipe) id: number) {
    return this.estatusEquiposService.borrar(id);
  }
}
