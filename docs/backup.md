# 数据库备份

本仓库是**公开**的，且库里存有私人事务 / CPF / 银行等敏感数据。因此每日备份在上传前必须加密；dump 内容只写入文件，**不得**打印到 Actions 日志。

## 备份什么

工作流：`.github/workflows/database-backup.yml`

- **时间**：每天 UTC 18:00（新加坡时间次日 02:00）；也可手动触发（`workflow_dispatch`）
- **内容**：Supabase `roles` + `schema` + **仅 `public` schema 的 data**（`--data-only --use-copy --schema public`）。登录用的是应用自己的 `public.webauthn_*` 表，与 `auth.users` 无外键；`auth` / `storage` 等平台内部数据故意不进备份。
- **导出校验**：静默检查 `webauthn_credentials`、`items`、`dashboard_blocks` 是否同时出现在 `schema.sql`（`CREATE TABLE`）与 `data.sql`（`COPY`）中
- **产物**：加密文件 `database-backup.tar.gz.gpg`，artifact 名 `database-backup-<run_id>`，保留 30 天
- **还原校验（同一次 run）**：`verify-restore` job（`needs: backup`）下载本 run 的 artifact，用 `BACKUP_PASSPHRASE`（fd 3）解密后，在一次性 `postgres:17` scratch 容器中按 **roles → schema → data** 还原，并断言上述核心表存在且行数 > 0。日志只打印各表 `pass`/`fail`，不打印行数或任何行内容；结束后删除明文。

### 还原校验里可容忍的噪声

- **roles.sql**：部分语句会因「角色已存在 / 无法创建或改动 Supabase 托管角色」失败；与业务数据无关，仅在出现其它 `ERROR` 时判失败。
- **schema.sql**：过滤仅托管环境提供的扩展（如 `supabase_vault`）；应用 `public` 核心表不依赖它们。schema / data 本身使用 `ON_ERROR_STOP=1`。
- **预创建 stub**：scratch 库会幂等创建 `anon` / `authenticated` / `service_role`、`pgcrypto` / `uuid-ossp`，以及空的 `supabase_realtime` publication（托管 dump 会去掉 `CREATE PUBLICATION`，但仍含 `ALTER PUBLICATION ... OWNER TO` 与 `ADD TABLE`）。

## 需要配置的仓库 Secrets

在 GitHub → Settings → Secrets and variables → Actions 中设置（勿写入代码或文档真实值）：

| Secret | 说明 |
|--------|------|
| `SUPABASE_DB_URL` | 直连 Postgres 的连接串（用于 `supabase db dump`） |
| `BACKUP_PASSPHRASE` | GPG 对称加密口令；**必须与 bingetrack.ing 所用口令不同** |

缺任一 secret 时工作流会立刻失败并提示设置二者。

> **CLI 说明（2.115.0）**：`supabase db dump --help` 没有「完全不经 `--db-url`」的 remote 目标选项（必须带该旗标才能走 remote）。工作流从已注入的 `SUPABASE_DB_URL` 解析出 libpq 的 `PG*` 环境变量，再以空的 `--db-url` 选定 remote，使连接串/口令不出现在进程 argv（不 echo、不写日志）。

## 手动触发

1. GitHub → Actions → **Database backup**
2. **Run workflow** → 选 `main` → Run
3. 跑完后确认 `backup` 与 `verify-restore` 均成功；Artifacts 可下载 `database-backup-<run_id>`

## 下载、解密与本地验证还原

在本地（或任意**非生产** scratch 库）操作。口令从本机密码管理器取，不要写进 shell 历史时可用交互式提示。步骤与 CI `verify-restore` 对齐。

```bash
# 1) 解出 artifact 里的 .gpg 后解密并解包
gpg -d database-backup.tar.gz.gpg | tar -xz

# 得到：roles.sql  schema.sql  data.sql

# 2) 预备 scratch 角色、常用扩展，以及托管 dump 会引用的空 publication（与 CI 一致）
#    CREATE 被 dump 去掉后，仍可能出现 OWNER TO / ADD TABLE。
psql "$SCRATCH_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
DO $$ BEGIN
  CREATE PUBLICATION supabase_realtime;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
SQL

# 3) roles.sql：不加 ON_ERROR_STOP 以执行全部语句，容忍「已存在 / 无法改动 Supabase 托管角色」类 ERROR；其它 ERROR 应失败
set +e
psql "$SCRATCH_DATABASE_URL" -f roles.sql >roles_restore.log 2>&1
roles_rc=$?
set -e
if [ "$roles_rc" -ne 0 ] || grep -Eq '(^|: )ERROR:' roles_restore.log; then
  if grep -E '(^|: )ERROR:' roles_restore.log \
    | grep -Eiv \
      -e 'already exists' \
      -e 'duplicate_object' \
      -e 'must be owner of' \
      -e 'must be member of role' \
      -e 'permission denied' \
      -e 'cannot alter' \
      -e 'cannot drop' \
    | grep -q .; then
    echo "Unexpected failure while restoring roles.sql" >&2
    grep -E '(^|: )ERROR:' roles_restore.log || true
    exit 1
  fi
fi
rm -f roles_restore.log

# 4) schema.sql：过滤仅托管环境提供的扩展后再严格还原
grep -Ev 'CREATE EXTENSION.*(supabase_vault|pg_graphql|pg_net|pg_stat_statements)' \
  schema.sql > schema_scratch.sql
psql "$SCRATCH_DATABASE_URL" -v ON_ERROR_STOP=1 -f schema_scratch.sql

# 5) data.sql（关掉触发器，与 Supabase 官方还原说明一致）
psql "$SCRATCH_DATABASE_URL" -v ON_ERROR_STOP=1 \
  --command 'SET session_replication_role = replica' \
  -f data.sql

# 6) 用完删除明文
rm -f roles.sql schema.sql schema_scratch.sql data.sql
```

还原后抽查核心表即可确认备份可用（本地可看行数；CI 日志不会打印行数）。**不要**把解密后的 SQL 提交进仓库，也**不要**对生产库执行上述还原。

## 安全注意

- 公开仓库的 artifact 任何已登录 GitHub 用户都可能下载，因此必须加密上传
- Actions 日志可见：工作流刻意不 `cat` / 不打印 dump 或表内容
- 明文目录在加密成功后删除；两个 job 均有 `if: always()` 清理步骤；校验 job 另有 EXIT trap；本地验证完也应删除明文 `.sql`
