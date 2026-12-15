import { IsIn } from 'class-validator';
import { COURIER_VEHICLE_TYPES, CourierVehicleType } from '../../order/dto/create-courier-order.dto';

export class UpdateCourierVehicleDto {
  @IsIn(COURIER_VEHICLE_TYPES)
  courierVehicle: CourierVehicleType;
}
