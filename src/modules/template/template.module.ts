import { Module } from '@nestjs/common'
import { SmsTemplateController } from '@/modules/template/template.controller'
import { SmsTemplateService } from '@/modules/template/template.service'
import { SmsTemplateUtilsService } from '@/modules/template/template.utils.service'

/** 客户短信模板模块；模板归属当前登录客户，模板类型由模板自身维护。 */
@Module({
    controllers: [SmsTemplateController],
    providers: [SmsTemplateService, SmsTemplateUtilsService],
    exports: [SmsTemplateUtilsService]
})
export class SmsTemplateModule {}
