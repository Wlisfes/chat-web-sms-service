import { Module } from '@nestjs/common'
import { smsFileGarageClientProvider, smsFileGarageConfigProvider } from '@/modules/file/file.options'
import { SmsFileController } from '@/modules/file/file.controller'
import { SmsFileService } from '@/modules/file/file.service'
import { SmsFileUtilsService } from '@/modules/file/file.utils.service'

/** 客户号码文件模块；文件归属当前登录客户，内容进 Garage，数据库只保存对象键和统计。 */
@Module({
    controllers: [SmsFileController],
    providers: [smsFileGarageConfigProvider, smsFileGarageClientProvider, SmsFileService, SmsFileUtilsService],
    exports: [SmsFileUtilsService]
})
export class SmsFileModule {}
