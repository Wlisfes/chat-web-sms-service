import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { SmsLivenessResponseDto } from '@/dto/sms-response.dto'
import * as HealthDto from '@/health/dto/health.dto'
import { HealthService } from '@/health/health.service'

@Injectable()
export class AppService {
    constructor(
        private readonly logger: Logger,
        private readonly healthService: HealthService
    ) {}

    /** SMS 服务欢迎信息。 */
    public async httpBaseSmsWelcome(): Promise<string> {
        // Logger 通过依赖注入获取；不要再传第二个上下文参数，避免上下文与消息混排。
        this.logger.log('正在获取欢迎信息')
        return 'Hello World!'
    }

    /** SMS 服务进程存活状态。 */
    public async httpBaseSmsLiveness(): Promise<SmsLivenessResponseDto> {
        return { status: 'UP' }
    }

    /** SMS 服务就绪状态；依赖未就绪时返回 503 并附带明细。 */
    public async httpBaseSmsReadyHealth(): Promise<HealthDto.ServiceReadinessResponseDto> {
        const result = await this.healthService.getReadiness()
        if (result.status !== 'UP') {
            throw new ServiceUnavailableException({ message: 'SMS 服务尚未就绪', data: result })
        }
        return result
    }
}
