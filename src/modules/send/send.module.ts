import { Module } from '@nestjs/common'
import { FeignClientCrmManager, FeignModule } from '@wlisfes/chat-web-base-schema/feign'
import { SmsAppModule } from '@/modules/app/app.module'
import { SmsBillingModule } from '@/modules/billing/billing.module'
import { SmsFileModule } from '@/modules/file/file.module'
import { SmsCustomerTaskController } from '@/modules/send/send.controller'
import { SmsSendService } from '@/modules/send/send.service'
import { SmsTaskModule } from '@/modules/task/task.module'
import { SmsTemplateModule } from '@/modules/template/template.module'

/** 客户网页发送。内部 /task/create 和 /dispatch/submit 仍要求调用方传 userKeyId。 */
@Module({
    imports: [
        FeignModule.register([FeignClientCrmManager]),
        SmsAppModule,
        SmsTemplateModule,
        SmsFileModule,
        SmsBillingModule,
        SmsTaskModule
    ],
    controllers: [SmsCustomerTaskController],
    providers: [SmsSendService],
    exports: [SmsSendService]
})
export class SmsSendModule {}
