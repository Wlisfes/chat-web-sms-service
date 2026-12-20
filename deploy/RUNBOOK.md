# SMS 部署与排障手册

## 当前形态

SMS 是按 `chat-web-skyline-service` 工程基准开发的 NestJS 服务，只在 `chat-home-server` 使用 Docker 部署。Runner 标签为 `chat-home-server`，GitHub Environment 为 `production-home`。

负责客户短信应用与短信报价。公网入口为 Gateway `/api/sms/**`，服务间入口为 Gateway `/feign/sms/**`；本仓库不得擅自修改 Gateway。

## 容器基线

- Compose 项目：`chat-web-service`
- Compose 服务：`sms-service`
- 容器：`chat-web-sms-service`
- 容器端口：`5060`；发布地址由 `HOST_BIND_IP` 控制，默认同机探活
- 外部网络：`chat-web-infrastructure`
- 健康接口：`GET /health/live`、`GET /health`、`GET /health/ready`（后两者检查业务表与 Redis，未就绪返回 503）
- 公开入口：Gateway `/api/sms/**`；服务间入口：Gateway `/feign/sms/**`
- 日志：`json-file`，单文件最大 `20m`，保留 `30` 个文件

## 配置

机器配置位于 `/opt/chat-web-sms-service/.env`，从 `deploy/.env.example` 复制后填写。真实命名空间、密码和 Token 不得提交。

首次启动前需要在 Nacos 创建 Data ID `chat-web-sms-service.yaml`（本地开发示例为 `chat-web-sms-service-development.yaml`）。必须包含 `database.chat-web-sms`、`redis`、`gateway.feign`（含 `service_token`）、`gateway.principal` 和 `server.secret`。`server.secret` 用于短信应用密钥加密，必须与历史密文加密时的值一致。Redis 节点使用 `redis.host`、`redis.port`、`redis.database: 7`、`redis.tls` 和 `redis.connectTimeoutMs`，密码只放在该 Data ID 中。不要把真实密钥写入仓库。

同机部署不要设置 `NACOS_REGISTER_IP`。留空后服务注册容器网卡 IP，供同一 Docker 网络中的 Gateway 访问。只有确认 Gateway 能直接访问该地址的 `5060` 时才填写。

## 数据库

数据库 `chat-web-sms`。`deploy.sh` 在切换容器前运行 `dist/cli/apply-schema-bootstrap.js`：配置账号已是单库账号时直接执行，否则创建 `sms_mig_` 前缀的临时单库账号执行共享包 `chat-web-sms-mysql` 的增量 SQL，结束后回收。执行记录在 `tb_sms_schema_migration`，已执行文件的校验和变化时中止部署。TypeORM 必须保持 `synchronize: false`。

## 验证

```bash
docker inspect chat-web-sms-service --format '{{.Config.Image}} {{.State.Health.Status}} {{.RestartCount}}'
docker exec chat-web-sms-service node -e "require('http').get('http://127.0.0.1:5060/health/live', response => process.exit(response.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"
docker logs --tail 100 chat-web-sms-service
```

也可通过 Gateway `/api/sms/health/live`、`/api/sms/health`、`/api/sms/health/ready` 探活（网关对 `/api/<service>/health` 免 Bearer）。

## 接口 404 排查

Gateway 只代理 `/api/<service>/**` 与 `/feign/<service>/**`。直接打 `http://127.0.0.1:5000/dispatch/submit/simulate/batch` 这类裸路径会返回 `Cannot POST ...`（业务码 404），正确路径是 `/api/sms/dispatch/submit/simulate/batch`。网关统一用 HTTP 200 + `body.code` 表达业务码，排查时看 `body.code` 而不是 HTTP 状态码；`401`（缺 Bearer 或缺 `x-gateway-principal`）、`400`（参数校验）都不是 404。

部署后执行仓库根目录的巡检脚本，覆盖全部 `/api/<service>/health` 与本次新增的业务接口，出现 404 会以非零状态退出：

```bash
node tools/check-no404.cjs http://127.0.0.1:5000
```

脚本用 `node:http` 而非 `fetch`，因为 undici 把 `5060`（SIP）列为 bad port，直连 `5060` 会误报 `fetch failed`。
