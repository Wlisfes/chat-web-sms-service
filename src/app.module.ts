import { AuthorizationGuard, AuthorizationModule, GatewayPrincipalGuard, GatewayPrincipalModule } from '@wlisfes/chat-web-base-schema/auth'
import { forRootNacosRuntimeOptions, NacosModule } from '@wlisfes/chat-web-base-schema/nacos'
import { HttpResponseModule } from '@wlisfes/chat-web-base-schema/interceptor'
import { RabbitmqModule } from '@wlisfes/chat-web-base-schema/rabbitmq'
import { SMS_RABBITMQ_VHOST } from '@/modules/dispatch/dispatch.constants'
import { DispatchModule } from '@/modules/dispatch/dispatch.module'
import { setupSmsTopology } from '@/modules/dispatch/dispatch.topology'
import { setupSmsTaskTopology } from '@/modules/task/task.topology'
import { SmsQuoteModule } from '@/modules/quote/quote.module'
import { DatabaseModule } from '@/database/database.module'
import { Logger, Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { APP_GUARD } from '@nestjs/core'
import { AppController } from '@/app.controller'
import { AppService } from '@/app.service'
import { FeignModule } from '@/feign/feign.module'
import { SmsAppModule } from '@/modules/app/app.module'
import { SmsTaskModule } from '@/modules/task/task.module'
import { SmsBillingModule } from '@/modules/billing/billing.module'
import { SmsFileModule } from '@/modules/file/file.module'
import { SmsRecordModule } from '@/modules/record/record.module'
import { SmsSendModule } from '@/modules/send/send.module'
import { SmsTemplateModule } from '@/modules/template/template.module'

@Module({
    imports: [
        HttpResponseModule,
        ConfigModule.forRoot({ isGlobal: true }),
        NacosModule.forRoot(forRootNacosRuntimeOptions(process.env)),
        DatabaseModule,
        RabbitmqModule.forRoot({
            vhost: SMS_RABBITMQ_VHOST,
            setup: async channel => {
                await setupSmsTopology(channel)
                await setupSmsTaskTopology(channel)
            }
        }),
        GatewayPrincipalModule,
        AuthorizationModule,
        SmsAppModule,
        SmsTemplateModule,
        SmsFileModule,
        SmsBillingModule,
        SmsTaskModule,
        SmsSendModule,
        SmsRecordModule,
        DispatchModule,
        SmsQuoteModule,
        FeignModule
    ],
    controllers: [AppController],
    providers: [
        Logger,
        AppService,
        { provide: APP_GUARD, useExisting: GatewayPrincipalGuard },
        { provide: APP_GUARD, useExisting: AuthorizationGuard }
    ]
})
export class AppModule {}
