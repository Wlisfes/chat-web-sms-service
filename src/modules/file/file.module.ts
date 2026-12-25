import { Module } from '@nestjs/common'
import { FeignClientStorageManager, FeignModule } from '@wlisfes/chat-web-base-schema/feign'
import { SmsFileController } from '@/modules/file/file.controller'
import { SmsFileService } from '@/modules/file/file.service'
import { SmsFileUtilsService } from '@/modules/file/file.utils.service'

/** 客户号码文件模块；文件归属当前登录客户，内容经 Storage 服务写入 Garage，数据库只保存对象键和统计。 */
@Module({
    imports: [FeignModule.register([FeignClientStorageManager])],
    controllers: [SmsFileController],
    providers: [SmsFileService, SmsFileUtilsService],
    exports: [SmsFileUtilsService]
})
export class SmsFileModule {}
