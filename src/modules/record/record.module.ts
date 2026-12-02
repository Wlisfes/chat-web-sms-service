import { Module } from '@nestjs/common'
import { SmsRecordController } from '@/modules/record/record.controller'
import { SmsRecordService } from '@/modules/record/record.service'
import { SmsStatController } from '@/modules/record/stat.controller'

/** 客户发送记录和发送统计。只读当前客户，不导出明细。 */
@Module({
    controllers: [SmsRecordController, SmsStatController],
    providers: [SmsRecordService]
})
export class SmsRecordModule {}
