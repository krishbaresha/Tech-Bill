import {
  IsArray,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  ArrayMinSize,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaymentMethod } from '@prisma/client';

export class ReturnedExchangeItemDto {
  @IsString()
  serialNumber: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  returnPrice?: number;

  @IsIn(['in_stock', 'damaged', 'repair'])
  @IsOptional()
  returnCondition?: 'in_stock' | 'damaged' | 'repair';
}

export class CreateExchangeDto {
  @IsUUID()
  originalSaleId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnedExchangeItemDto)
  returnedItems: ReturnedExchangeItemDto[];

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  newSerials: string[];

  @IsOptional()
  customPrices?: Record<string, number>;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  discountAmount?: number;

  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  createdAt?: string;
}
