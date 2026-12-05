import { Transform } from 'class-transformer';
import { IsIP, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Datos que llegan del formulario "Administrar segmentos" (alta y edición). */
export class SegmentoRedDto {
  /** Alias de la subestación (AKD, KNT-STAT...). Agrupa los segmentos en Redes. */
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'Falta la subestación.' })
  @MaxLength(20)
  sitio: string;

  /** Nombre largo de la subestación; opcional, se usa si la base no lo tiene. */
  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  subestacion?: string;

  @Transform(recortar)
  @Matches(/^\d{1,4}$/, { message: 'La VLAN debe ser un número (por ejemplo 330).' })
  vlan: string;

  /** Uso del segmento: INTRANET, RADIO, SCADA-ZOTCNC... */
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'Falta el uso del segmento.' })
  @MaxLength(60)
  nombre: string;

  @Transform(recortar)
  @IsIP(4, { message: 'La red no es una dirección válida.' })
  red: string;

  @Transform(recortar)
  @IsIP(4, { message: 'La máscara no es válida.' })
  mascara: string;

  @Transform(recortar)
  @IsIP(4, { message: 'El gateway no es una dirección válida.' })
  gateway: string;

  @Transform(recortar)
  @IsIP(4, { message: 'El broadcast no es una dirección válida.' })
  broadcast: string;
}
