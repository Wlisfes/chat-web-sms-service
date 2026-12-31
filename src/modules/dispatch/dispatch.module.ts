import { Module } from '@nestjs/common'
import { DispatchController } from '@/modules/dispatch/dispatch.controller'
import { DispatchUtilsService } from '@/modules/dispatch/dispatch.utils.service'
import { DispatchService } from '@/modules/dispatch/dispatch.service'

@Module({
    controllers: [DispatchController],
    providers: [DispatchUtilsService, DispatchService],
    exports: [DispatchUtilsService]
})
export class DispatchModule {}
