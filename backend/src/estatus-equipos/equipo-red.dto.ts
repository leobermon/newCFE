import { Transform } from 'class-transformer';
import { IsIn, IsIP, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Datos que llegan del formulario "Administrar equipos" (alta y edición). */
export class EquipoRedDto {
  /** Alias de la subestación (BLM, NIZ, RMY...). Agrupa los equipos en Estatus equipos. */
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'Falta la subestación.' })
  @MaxLength(20)
  sitio: string;

  /** Nombre largo de la subestación, el que sale de título en la tarjeta. */
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'Falta el nombre de la subestación.' })
  @MaxLength(100)
  subestacion: string;

  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'Falta el nombre del equipo.' })
  @MaxLength(100)
  nombre: string;

  @Transform(recortar)
  @IsIP(4, { message: 'La dirección IP no es válida.' })
  ip: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  usuario?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  contrasena?: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(45)
  loopback1?: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(45)
  loopback2?: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  modelo?: string;

  @IsIn(['ssh', 'browser'], { message: 'El acceso debe ser ssh o browser.' })
  acceso: 'ssh' | 'browser';

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  comentario?: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  version?: string;
}
