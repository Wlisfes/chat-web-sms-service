import { Module } from '@nestjs/common'
import { SmsBillingService } from '@/modules/billing/billing.service'

/** 短信生效报价查询。供客户发送和到点展开计价，不改报价发布流程。 */
@Module({
    providers: [SmsBillingService],
    exports: [SmsBillingService]
})
export class SmsBillingModule {}
