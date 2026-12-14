import { SIX_DIGIT_DAY_ORDERS, type PickIssueDayOrder, type SixDigitDayOrder } from '@bookorbit/types';
import { IsIn } from 'class-validator';

export class PickIssueDayOrderDto implements PickIssueDayOrder {
  @IsIn(SIX_DIGIT_DAY_ORDERS) order!: SixDigitDayOrder;
}
