import { Module } from '@nestjs/common'
import { FeignClientCrmManager, FeignModule } from '@wlisfes/chat-web-base-schema/feign'
import { SmsAppModule } from '@/modules/app/app.module'
import { SmsBillingModule } from '@/modules/billing/billing.module'
import { SmsFileModule } from '@/modules/file/file.module'
import { SmsTaskConsumer } from '@/modules/task/task.consumer'
import { SmsTaskController } from '@/modules/task/task.controller'
import { SmsTaskExpandService } from '@/modules/task/task.expand.service'
import { SmsTaskMineService } from '@/modules/task/task.mine.service'
import { SmsTaskService } from '@/modules/task/task.service'
import { SmsTaskQueueService } from '@/modules/task/task.queue.service'
import { SmsTaskUtilsService } from '@/modules/task/task.utils.service'

/** 短信任务模块；客户快照通过 CRM Feign 查询，应用快照读取本库短信应用。 */
@Module({
    imports: [FeignModule.register([FeignClientCrmManager]), SmsAppModule, SmsFileModule, SmsBillingModule],
    controllers: [SmsTaskController],
    providers: [SmsTaskService, SmsTaskMineService, SmsTaskUtilsService, SmsTaskQueueService, SmsTaskExpandService, SmsTaskConsumer],
    exports: [SmsTaskUtilsService, SmsTaskQueueService]
})
export class SmsTaskModule {}
