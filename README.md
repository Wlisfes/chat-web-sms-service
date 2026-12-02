# Chat Web SMS Service

基于 `chat-web-skyline-service` 工程基准的 NestJS 11 SMS 服务，负责客户短信应用与短信报价。

## 环境

- Node.js 22
- Yarn 1.22.22

## 本地运行

复制 `.env.example` 为 `.env`，填写 Nacos Namespace ID：

```bash
cp .env.example .env
node scripts/yarn-auth.cjs install --frozen-lockfile --check-files --ignore-scripts
yarn dev
```

本地启动会优先使用 Nacos 客户端默认端口 `7777`；如果检测到端口冲突，启动脚本会自动随机选择可用端口，不需要配置到 Nacos。

未设置 `PORT` 时需要在 `.env` 中配置。模板默认监听 `5060`：

- `GET /` 返回 `Hello World!`
- `GET /health/live` 返回进程存活状态

对外访问经 Gateway `/api/sms/**`：

- `POST /api/sms/app/*`：客户短信应用
- `POST /api/sms/template/*`：客户短信模板
- `POST /api/sms/quote/*`：短信报价草稿与正式报价

客户侧 mine 接口不接受 userKeyId，身份与短信应用、短信模板 mine 接口一样从 token 的 uid 解析。内部 /task/create 和 /dispatch/submit 仍由调用方传 userKeyId。网关去掉 /api/sms 后，服务内路径如下。

- POST /api/sms/file/mine/column：号码文件分页
- POST /api/sms/file/mine/summary：文件数、可用号码、待处理
- POST /api/sms/file/mine/upload：上传 CSV、TXT、XLSX，字段名 file
- POST /api/sms/file/mine/delete：按 keyIds 或 keyId 删除
- POST /api/sms/file/mine/resolve：详情和无效样例
- POST /api/sms/file/mine/select：已校验文件，并返回 unavailableCount
- POST /api/sms/quote/mine/preview：发送报价预览，不落任务。金额是实际金额
- POST /api/sms/task/mine/create：创建 source=web 的发送任务
- POST /api/sms/task/mine/column：当前客户的发送任务
- POST /api/sms/task/mine/summary：待发送、发送中、已完成、失败
- POST /api/sms/task/mine/resolve：任务详情
- POST /api/sms/task/mine/cancel：取消待发送任务。已开始时 code 为 409
- POST /api/sms/record/mine/column：打码后的发送记录
- POST /api/sms/stat/mine/summary：按时间范围汇总，不返回按日序列

号码文件对象存储读取本服务 Nacos garage 节点，键名与 Skyline 一致。库内金额仍放大一百万倍，mine 接口返回实际金额。

服务间访问经 Gateway `/feign/sms/**`，由共享 `FeignClientSmsManager` 定义契约：`/feign/sms/app/count/resolve` 按客户统计短信应用数量，`/feign/sms/app/column/resolve` 按短信应用主键批量返回摘要（不含密钥和推送地址，供 SRM 路由绑定和选路使用）。

服务通过 `@wlisfes/chat-web-base-schema` 的 `NacosModule` 读取 `chat-web-sms-service-development.yaml` 并注册实例。

## 当前边界

- 数据库 `chat-web-sms`，Nacos 节点 `database.chat-web-sms`；实体与增量 SQL 来自 `@wlisfes/chat-web-base-schema/chat-web-sms-mysql`。
- 客户与客户配置通过 CRM Feign 查询，基础价格与汇率通过 Finance Feign 查询，使用 Nacos `gateway.feign.service_token` 服务凭据。
- 短信应用密钥依赖 Nacos `server.secret`，必须与历史密文的加密值一致。

## 共享基础包

项目安装 `@wlisfes/chat-web-base-schema`，并按照该包的 `peerDependencies` 与 Skyline 锁定的版本补齐：

- `@nestjs/swagger`、`@nestjs/typeorm`
- `class-transformer`、`express`
- `js-yaml`、`mysql2`、`redis`、`typeorm`

这些依赖用于保证 Base Schema 的导出入口可以正常解析。TypeORM 保持 `synchronize: false`，启动时不会改表；表结构由部署前的 Schema 增量 SQL 管理。`@wlisfes` 私有包通过仓库 `.npmrc` 指向 GitHub Packages，`yarn run install` 和 `yarn run base:update` 会依次复用 `NODE_AUTH_TOKEN`、`gh auth token` 或用户级 `~/.npmrc` 中的 GitHub Packages Token。

## 验证

```bash
yarn format:check
yarn test
```

## 部署

仓库保留 `chat-home-server` Docker 自动部署。只有合并到 `main` 后才触发构建部署；日常开发继续使用 `developer`。部署细节见 `deploy/RUNBOOK.md`。
