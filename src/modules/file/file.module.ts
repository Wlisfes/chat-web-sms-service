import { Module } from '@nestjs/common'
import { SmsFileController } from '@/modules/file/file.controller'
import { SmsFileService } from '@/modules/file/file.service'
import { SmsFileStorage } from '@/modules/file/file.storage'

/** 客户号码文件。对象存储走本服务 Nacos garage 节点，表结构来自共享 schema。 */
@Module({
    controllers: [SmsFileController],
    providers: [SmsFileService, SmsFileStorage],
    exports: [SmsFileService, SmsFileStorage]
})
export class SmsFileModule {}
