# SMS 部署变更记录

## 2026-12-26（更新）：号码文件详情恢复为业务字段结构

- 影响机器：`chat-home-server`。
- 变更内容：`POST /api/sms/file/mine/resolve`（`httpBaseSmsResolveMineFile`）的响应改回业务字段结构 `fileId、fileName、fileSize、fileKey、fileUrl、checkUrl、expires`，不再原样透出 storage 下载预签名响应里的 `url、expire、bucket、key、headers、method` 等内部字段；`fileUrl` 取预签名 `url`，`expires` 取预签名 `expire`（yyyy-MM-dd HH:mm:ss）。同步更新 `SmsFileResolverResponseDto` 与单元测试（64 项）。
- 验证命令：`yarn format:check`、`yarn build`、`yarn test` 通过。
- 依赖：`@wlisfes/chat-web-base-schema` 升级至 1.7.68（`StoragePresignResponseDto.expire` 自 1.7.67 才有，原 1.7.66 类型检查会失败）。

## 2026-12-26（更新）：移除号码文件内容预览接口

- 影响机器：`chat-home-server`。
- 变更内容：下线 `POST /api/sms/file/mine/content`（`httpBaseSmsContentMineFile`）接口，移除对应的 controller、service 方法、入参/响应 DTO（`ContentMineSmsFileDto`、`SmsFileContentResponseDto`）与 `SMS_NUMBER_FILE_PREVIEW_ROWS` 常量；客户前端 `chat-web-base-customer` 的 API 封装同步移除。号码文件上传解析仍使用 `readSmsNumberWorkbookAll`，不受影响。
- 验证命令：`yarn format:check`、`yarn build`、`yarn test`（63 项）通过。

## 2026-12-26（更新）：号码文件上传改调存储层二进制上传接口

- 影响机器：`chat-home-server`。
- 变更内容：`httpBaseSmsUploadMineFile` 改为调用 `httpBaseStorageUploadObject`（二进制请求体）上传，由 storage 生成对象键、按内容类型生成文件名、上传 Garage、写 `tb_storage_file` 并返回 `fileId、fileName、fileKey、fileSize、fileUrl、bucket、source`；sms 落库使用返回的 `fileName`、`fileSize`。上传响应 `fileUrlExpiresAt` 更名为 `expires`，格式 `yyyy-MM-dd HH:mm:ss`；文件内容读取改走二进制下载。依赖 `@wlisfes/chat-web-base-schema` 升级至 1.7.63（需先发布共享包并部署 `chat-web-storage-service`）。
- 验证命令：`yarn test`（61 项）；上传号码文件后响应带 `fileUrl` 与 `expires`，`tb_storage_file` 出现对应记录。

## 2026-12-25（更新）：上传改由存储层生成键并返回临时下载地址

- 影响机器：`chat-home-server`。
- 变更内容：`uploadStorageBuffer` 入参由 `key` 改为 `directory`，对象键由存储层按「目录/随机 UUID」生成并返回 `id`、`key`、`fileUrl`（默认 900 秒过期的预签名下载地址，只返回前端不落库）；`fileId` 直接用返回的 `id`。上传校验改用 base-schema 通用 `@UploadedFile({ maxSize, maxSizeMessage })` 参数装饰器，Controller 不再写空文件/大小判断。上传响应新增 `fileUrl`、`fileUrlExpiresAt`。需同步部署 `chat-web-storage-service` 与 base-schema 1.7.58。
- 验证命令：`yarn test`（59 项）；上传号码文件后响应带 `fileUrl`，Garage `web` 桶出现 `sms/sheet/{uuid}` 对象。

## 2026-12-25（更新）：号码文件改用共享包 uploadStorageBuffer 直传

- 影响机器：`chat-home-server`。
- 变更内容：上传改调共享包封装方法 `FeignClientStorageManager.uploadStorageBuffer`（内部申请预签名地址后把文件 Buffer 直传 Garage），SMS 不再手写 fetch；Storage 的 Base64 中转上传端点已同步下线。数据库写入失败时仍调用 `POST /feign/storage/object/delete` 清理。上传大小上限仍为 100MB。
- 依赖：`@wlisfes/chat-web-base-schema` ≥ 1.7.57，并已部署不含 `/object/put` 的 `chat-web-storage-service`。
- 验证命令：`yarn test`；实际上传一个号码文件后 Garage `web` 桶出现 `sms/sheet/{uuid}` 对象。

## 2026-12-25：号码文件上传改用 Storage 服务 Feign

- 影响机器：`chat-home-server`。
- 变更内容：号码文件上传由 SMS 自建 Garage 封装（`@aws-sdk/client-s3`、`file.options.ts`、`file.utils.service.ts` 的 S3 操作）改为调用 `chat-web-storage-service` 的 Feign 接口 `POST /feign/storage/object/put`（Base64 传递内容），数据库写入失败时调用 `POST /feign/storage/object/delete` 清理。对象键为 `sms/sheet/{uuid}`；号码解析与模板生成仍留在 SMS。
- 依赖：包含 Storage Feign 契约的 `@wlisfes/chat-web-base-schema`（≥1.7.56），并已部署 `chat-web-storage-service` 与网关 `/feign/storage` 路由。
- 机器侧操作：Nacos `chat-web-sms-service.yaml` 无需再给 SMS 配置 `garage` 节点（Storage 服务读取它自己的 `garage` 节点）；`.env` 无需修改。确认 `gateway.feign.url`、`gateway.feign.service_token` 已配置且 Storage 服务已上线。
- 验证命令：`yarn test`；上传号码文件后返回的 `fileKey` 不变，Garage `web` 桶出现对应对象；关掉 SMS 数据库写入时对象被删除不留孤儿。
- 回滚方法：回退 SMS 镜像到使用 `@aws-sdk/client-s3` 直连 Garage 的版本，并恢复 Nacos `garage` 节点。

## 2026-12-23：限制容器 CPU 与内存

- 影响机器：`chat-home-server`，Compose 项目 `chat-web-service`。
- 关联版本：仅部署配置变更，业务镜像和 `package.json` 版本不变。
- 变更内容：`deploy/compose.yml` 为 `chat-web-sms-service` 增加 `mem_limit: 512m`、`memswap_limit: 512m`、`cpus: '0.50'`，限制容器 CPU 和内存峰值，并将交换空间上限与物理内存上限设为一致。
- 机器侧操作：已同步 `/opt/chat-web-sms-service/compose.yml`，并通过 `docker update` 将相同限制即时应用到运行中的容器，无需重启或重建。
- GitHub Actions 同步：更新 `.github/workflows/deployment-files.b64` 中的 `compose.yml` 快照，确保流水线发布同一组资源限制。
- 验证命令：`docker inspect chat-web-sms-service` 的 `HostConfig.NanoCpus`、`Memory`、`MemorySwap` 与 Compose 一致；容器健康状态为 `healthy`，`/health/live` 返回 200。
- 回滚方法：删除上述三项资源限制并同步部署目录，执行 `docker compose -f /opt/chat-web-sms-service/compose.yml up -d --no-deps` 重建容器。

## 2026-12-06：号码文件 ID 改为对象键 UUID

- 影响机器：`chat-home-server`。
- 变更内容：`tb_sms_number_file.file_id` 由 16 位随机编号改为对象键末尾的 UUID，列宽改为 `varchar(36)`。已有占位编号从 `file_key` 回填。
- 依赖：包含 `20261206210500__tb_sms_number_file__widen_file_id.sql` 的 `@wlisfes/chat-web-base-schema`。
- 机器侧操作：部署时 apply-schema 自动执行增量 SQL。无需修改 `.env` 与 Nacos。
- 验证命令：`yarn test`；上传号码文件后，返回的 `fileId` 与 `fileKey` 末尾 UUID 一致。
- 回滚方法：回退 SMS 镜像。列宽不回滚，36 位 UUID 无法无损收窄为 16 位。

## 2026-12-06：号码文件存储桶改为 web

- 影响机器：`chat-home-server`。
- 变更内容：号码文件上传使用的默认存储桶由 `chat` 改为 Garage 实际全局别名 `web`。Nacos `garage.bucket` 仍优先于代码默认值。
- 机器侧操作：Nacos `chat-web-sms-service.yaml` 与 `chat-web-sms-service-development.yaml` 的 `garage.bucket` 已改为 `web`。无需修改 `.env`。
- 验证命令：登录后 `POST /api/sms/file/mine/upload` 上传号码模板，不再返回「Garage 对象不存在」。
- 回滚方法：把上述 Nacos 的 `garage.bucket` 改回原值并重启 SMS。已写入 `web` 的对象保留。

## 2026-12-05：短信报价状态刷新与报价缓存

- 影响机器：`chat-home-server`。
- 变更内容：SMS 接入 Redis index `7`，现行报价写入 `chat-web-sms:quote:rate`。新增服务间接口 `POST /feign/sms/quote/activate`，由 Task 每分钟调用，把到点的待生效改为已生效、到点的报价改为已失效，并重建报价缓存。
- 机器侧操作：在 Nacos `chat-web-sms-service.yaml` 增加 `redis` 节点，`redis.database` 固定为 `3`，密码只放在 Nacos。无需修改 `.env`。
- 验证命令：`yarn test`；任务管理「财务中心」能看到「短信报价状态刷新定时任务」，手动触发后执行日志记录生效、失效和缓存数量。
- 回滚方法：回退 SMS 与 Task 镜像。Redis 中的报价缓存可保留，确认无调用后删除 `chat-web-sms:quote:rate`。

## 2026-11-27：新增客户短信模板

- 影响机器：`chat-home-server`。
- 变更内容：新增 `tb_sms_template`，客户侧接口为 `GET /template/enums`、`POST /template/mine/{create,update,column,select,delete}`。模板类型跟随短信应用，新建和修改后进入待审核；已通过或已禁用的模板不能修改或删除。审核状态含待审核、已通过、未通过、已禁用，只有已通过的模板可以发送。
- 依赖：包含 `20261127231000__tb_sms_template__create.sql` 的 `@wlisfes/chat-web-base-schema`。
- 机器侧操作：部署时 apply-schema 自动建表。无需修改 `.env` 与 Nacos。
- 验证命令：`yarn test`；登录后 `POST /api/sms/template/mine/column` 返回当前客户的模板分页。
- 回滚方法：回退本服务镜像；`tb_sms_template` 可保留，确认无调用后手动删除。

## 2026-10-30：测试提交改用 21 位雪花 ID

- 变更内容：升级 `@wlisfes/chat-web-base-schema` 到 `1.7.28`。测试提交的 `msgId` 改为 `snowflakeResolve` 生成的 21 位数字；接收号码和内容用 faker 生成，编码和计费条数按内容计算。
- 机器侧操作：无需改 Nacos 或数据库。`msg_id` 仍是 `varchar(36)`，21 位数字可以写入。
- 验证命令：`yarn test`；调用测试提交接口后，返回的 `msgId` 为 21 位数字。
- 回滚方法：回退 SMS 镜像。已写入的短信 ID 保留。


## 2026-10-16（短信业务迁入）

- 承接原 CRM 的客户短信应用与短信报价，新增数据库 `chat-web-sms`（`tb_sms_app`、`tb_sms_quote_draft`、`tb_sms_quote`）。
- `deploy.sh` 在切换容器前执行 `dist/cli/apply-schema-bootstrap.js`，迁移失败时保留当前运行版本。
- Nacos 需补齐 `server.secret`（与 CRM 原值一致）。

## 2026-10-16

- 按 Skyline 工程基准初始化空项目部署模板。
- 容器名 `chat-web-sms-service`，Compose 服务名 `sms-service`，监听端口 `5060`。
- 健康检查使用 `GET /health/live`。同机部署默认不设置 `NACOS_REGISTER_IP`，注册容器网卡 IP。
- 当前没有短信库和共享 Schema，部署脚本不执行数据库迁移，也不回写 Nacos。

### 本机部署网络边界

- GitHub 托管任务负责源码检出、验证、镜像构建和部署文件编码，构建状态保留在 GitHub Actions。
- `chat-home-server` 自托管部署任务禁止使用 `actions/checkout`，也不得从 `codeload.github.com` 下载源码或 Action。
- 本机部署任务只接收 GitHub 构建任务输出的镜像引用和部署文件内容，然后从 GHCR 拉取镜像并执行本机 Docker 部署。
- 本机任务权限固定为 `contents: none`、`packages: read`，避免 Actions 为读取仓库隐式准备源码。
