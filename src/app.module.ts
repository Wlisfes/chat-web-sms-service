import { AuthorizationGuard, AuthorizationModule, GatewayPrincipalGuard, GatewayPrincipalModule } from '@wlisfes/chat-web-base-schema/auth'
import { forRootNacosRuntimeOptions, NacosModule } from '@wlisfes/chat-web-base-schema/nacos'
import { HttpResponseModule } from '@wlisfes/chat-web-base-schema/interceptor'
import { RabbitmqModule } from '@wlisfes/chat-web-base-schema/rabbitmq'
import { RedisModule } from '@wlisfes/chat-web-base-schema/redis'
import { SMS_RABBITMQ_VHOST } from '@/modules/dispatch/dispatch.constants'
import { SMS_REDIS_DATABASE } from '@/modules/quote/quote.constants'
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
import { SmsFileModule } from '@/modules/file/file.module'
import { SmsTaskModule } from '@/modules/task/task.module'
import { SmsTemplateModule } from '@/modules/template/template.module'

@Module({
    imports: [
        HttpResponseModule,
        ConfigModule.forRoot({ isGlobal: true }),
        NacosModule.forRoot(forRootNacosRuntimeOptions(process.env)),
        DatabaseModule,
        RedisModule.forRoot({ database: SMS_REDIS_DATABASE }),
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
        SmsFileModule,
        SmsTemplateModule,
        SmsTaskModule,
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
