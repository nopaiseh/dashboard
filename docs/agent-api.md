# 姐妹 Agent API 说明

域名：`https://nopaiseh.com`  
鉴权：所有者签发的 Bearer 令牌（`Authorization: Bearer <token>`）。  
令牌由阁主在专员详情页「令牌」标签（`/agents/[id]?tab=tokens`）签发；**明文只出现一次**，请立刻写入自己的保密环境变量。

## 安全规矩

1. 令牌只存在于你自己的保密环境变量（或密钥库），**绝不**写入聊天、日志、截图、工单、公开仓库。
2. 请求一律走 HTTPS；不要把令牌放进 URL 查询串。
3. 疑似泄露：立刻请所有者在专员详情页「令牌」标签（`/agents/[id]?tab=tokens`）吊销，再发新令牌。
4. 服务端密钥（如 `SUPABASE_SERVICE_ROLE_KEY`）从不离开 Vercel；姐妹侧拿不到、也不需要。

## 鉴权头

```http
Authorization: Bearer xjg_at_…
```

- 前缀 `xjg_at_` 为固定可识别前缀。
- 缺失 Bearer → `401`（不查库、不限流）。
- 无效 / 未知 / 已吊销 → 共享桶 `agent:invalid`（**60/分** + **1000/日**，全站共用）；未超限 → `401`，超限 → `429`。
- 进程内预检：本实例对 `agent:invalid` 另有内存计数（阈值与库表分钟桶相同）。查令牌表前若内存桶已超限 → 直接 `429`（不查表、不调 RPC）。本实例近期校验通过的哈希（仅存哈希，约 100 条 / 10 分钟 TTL）可跳过该预检，但仍走查表、吊销校验与按令牌限流，避免无效令牌洪泛锁死合法写入。
- 有效令牌限流（`agent:` + SHA-256 哈希，**跨实例**库表）：**60 次 / 分钟** 且 **1000 次 / 天**；超限 → `429`（`Retry-After` 头 + body `retryAfterSeconds`）。
- RPC 出错或约 1.5s 超时回退进程内限流；生产另有 Vercel 防火墙兜底。

## 字段约定（以代码为准）

| 字段 | 说明 |
|------|------|
| `kind` | `approval`（待批）/ `todo`（待办）/ `waiting`（待回音）。已移除的 `question_to_user` / `question_from_user` 会返回 `400` |
| `title` | 必填，≤200 |
| `body` | 可选，≤10000 |
| `project` | 可选，≤200 |
| `options` | 可选；最多 20；每项 `{ "key", "label" }`；key 唯一 |
| `due_at` | 可选；ISO datetime 或 `null` |
| `source_url` | 可选；**仅 https** 或 `null` |
| `status`（PATCH） | 姐妹仅可设 `done` / `withdrawn`；`approval` 且仍为 `open` 时只能 `withdrawn` |

校验失败统一 `400`（`invalid body` / `invalid query`）。敏感字段在库内加密；接口仍收发明文。

---

## POST `/api/agent/items` — 新建

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/items' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "kind": "approval",
    "title": "是否采购新显示器",
    "body": "预算约 2k，链接见 source_url",
    "project": "工位",
    "options": [
      { "key": "yes", "label": "批准" },
      { "key": "no", "label": "驳回" }
    ],
    "source_url": "https://example.com/product",
    "due_at": null
  }'
```

待办：

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/items' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "kind": "todo",
    "title": "整理本周纪要",
    "body": "周五前",
    "due_at": "2026-12-01T10:00:00.000Z"
  }'
```

待回音：

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/items' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"kind":"waiting","title":"等财务回函","body":"已催一次"}'
```

成功：`201`，body 含 `item`。

---

## PATCH `/api/agent/items/:id` — 更新

仅可改自己名下事项。改内容会把已决定事项退回 `open`；有本人决定后禁止改 `kind`。  
**不可**同时传内容字段与 `status: "withdrawn"`（`400`）。

```bash
curl -sS -X PATCH 'https://nopaiseh.com/api/agent/items/ITEM_UUID' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"title":"更新后的标题","body":"补充说明"}'
```

标完成 / 撤回：

```bash
curl -sS -X PATCH 'https://nopaiseh.com/api/agent/items/ITEM_UUID' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"status":"done"}'

# open 的 approval 只能 withdrawn
curl -sS -X PATCH 'https://nopaiseh.com/api/agent/items/ITEM_UUID' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"status":"withdrawn"}'
```

常见错误：`403` 非己事项；`409` 冲突；`404` 不存在；`422` 字段无法解密。

---

## GET `/api/agent/inbox` — 拉取已决定事项

```bash
curl -sS 'https://nopaiseh.com/api/agent/inbox' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN"

# 增量
curl -sS 'https://nopaiseh.com/api/agent/inbox?since=2026-11-01T00:00:00.000Z' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN"
```

返回该姐妹非 `open` 且已有最终决定的事项，以及相关决定流水；`invalidated` 表示内容事后变更、原决定失效。

---

## POST `/api/agent/items/:id/result-read` — 标已读

阁主决定后，姐妹确认已读（写入 `result_read_at`）：

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/items/ITEM_UUID/result-read' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN"
```

---

---

## Dashboard 区块（目标页并入后的通用数据层）

明文只允许：`category`、`block_type`、`sort_order`、拥有姐妹 `agent_id`、可选明文 `block_key`、时间戳。  
标题 / 数值 / 正文 / 一行标题 / 列表等内容一律进加密 `payload`（与 items 相同的 AES-256-GCM 信封 `v{N}:…`；AAD=`dashboard_blocks:{id}:payload:v{N}`；无遗留明文）。  
**无 DELETE**：只提供 POST/PATCH/PUT（按 key upsert）；写入经 RPC 与 `dashboard_block_events` 同事务。  
**看板写入权限（交集）**：有效权限 = `dashboard_writers(category, agent_id)` ∩ `agent_token_dashboards(token_id, category)`。任一侧没有该分类 → `403`（文案仅为 `forbidden`，不透露有哪些分类）。agent 对该分类的一切写操作（建分区、建/改/upsert block）都走此检查；区块写入 RPC 另带必填 `p_token_id`。owner 用 `PUT /api/owner/agents/:id/dashboard-access` 整组设置 writers（并同步未吊销令牌白名单）；`GET /api/owner/dashboard/writers` 可列出。签发新令牌时白名单自动继承当前 writers。  
返回解密 body 的响应带 `Cache-Control: no-store`。更改 `block_type` 时必须同时提交符合新类型的 `payload`，否则 `400`。

### `block_key` 按分区白名单

- `category` 规范化后为 `bank`：只接受 `BANK_BLOCK_KEYS`（见 `src/lib/bank-block-keys.ts`，28 个，如 `bank_conclusion`、`bank_acc_hsbc`、`bank_prog_emergency`、`bank_net`、`bank_ledger`、`bank_todos`…）。银行区块另走严格 zod（金额 number、`unit` 白名单、等式校验等；见下）。
- `category` 为 `cpf`：只接受 `CPF_BLOCK_KEYS`。
- `category` 为 `travel`：只接受 `travel_<slot>` 或 `travel_<trip>_<slot>`（见 `src/lib/travel-block-keys.ts`；slot：`overview` / `transport` / `stays` / `itinerary` / `documents` / `budget` / `todos` / `packing_emergency` / `candidates`）。旅行区块另走严格 zod（见下）。
- `category` 为 `subscription`：只接受 `SUBSCRIPTION_BLOCK_KEYS`（见 `src/lib/subscription-block-keys.ts`，10 个：`sub_conclusion` / `sub_total_month` / `sub_total_year` / `sub_next30` / `sub_all` / `sub_by_category` / `sub_by_card` / `sub_review` / `sub_todos` / `sub_assumptions`）。订阅区块另走严格 zod（见下）。
- 其他分类：维持原状（若带 `block_key` 仍按 CPF 白名单）。
- 交叉写入（CPF/bank/travel/subscription key 写入错误分区）→ `400`（`invalid payload`，不回显命中内容）。

明文列 `dashboard_blocks.block_key` + 唯一索引 `(section_id, block_key) WHERE block_key IS NOT NULL` 用于 upsert 原子性；加密 payload 内仍镜像同一 key。

### 订阅看板（`category: subscription`）写入指南

复用同一套分区 / 区块 / `dashboard_writers` / 按 key upsert；**不**另开表。owner 经 `PUT .../dashboard-access` 把 agent 加为 `subscription` 写入人（与 travel 相同：迁移**不**预置写入人；空列表 → 一律 403）。新令牌自动继承 writers（含 `subscription`）。**不**与 CPF/bank 自动绑定。

**隐私（强制）**

- 禁止卡号 / last4 / 账户号 / 邮箱 / 密码 / 订阅账号名；支付方式仅枚举 `card_hsbc` / `card_other` / `unknown`。
- 禁用键名（含 `last4` / `card_number` / `password` / `email` / `mobile` / `token` / `username` / `account` 等；与银行看板共用）与 ≥9 位连续数字 → 整包 `400`（不回显命中内容）。
- 金额为原币种 number；`currency` 枚举 `SGD|CNY|USD`；折合 SGD 由写入方预计算为 `monthly_sgd`（前端不做汇率换算）。
- 日期 `YYYY-MM-DD`（须为真实日历日，如 `2026-02-30` 拒收）；`cycle` 枚举 `monthly|yearly|every_30_days|every_360_days|every_2_years`。
- 列表最多 50 项；payload `.strict()`；PATCH 整份替换且必须带 `block_key`；同分区重复 `block_key` → `409`；**无 DELETE**。
- 仅所有者会话可读；无公开 / 分享 / 截图入口。

**区块与 `block_type`**

| block_key | block_type | 要点 |
|---|---|---|
| `sub_conclusion` | `text` | `title`、`text`（如在役项数 / 月费折合 / 未来 30 天将扣） |
| `sub_total_month` | `metric` | `title`、`value`（月费 SGD）、`label`、`unit`（`S$`）、可选 `delta_mom` |
| `sub_total_year` | `metric` | 同上，年化 |
| `sub_next30` | `list` | `items[]` JSON：`{service, amount, currency, date, remind_on, pay, monthly_sgd?}`，按 `date` 升序 |
| `sub_all` | `list` | `items[]` JSON：`{service, category, amount, currency, cycle, monthly_sgd, next_renewal, pay, auto_renew, flag}`；`category`=`phone|cloud|media|dev|domain|vpn|sport|other`；`flag`=`none|duplicate|unused|review` |
| `sub_by_category` | `chart_series` | `series[]`：`{t, v}`，`t` 为类别枚举 |
| `sub_by_card` | `list` | `items[]` JSON：`{pay, monthly_sgd, count}` |
| `sub_review` | `list` | `items[]` JSON：`{service, reason, note}`；`reason`=`duplicate|unused|big_spender|price_rise` |
| `sub_todos` | `list` | 同 `bank_todos`：`{title, sub, due, overdue?, info?, irreversible?}` |
| `sub_assumptions` | `text` | `title`（估算说明）、`text` 多行 |

FAKE 示例（upsert 月费合计；勿用真实金额）：

```bash
curl -sS -X PUT 'https://nopaiseh.com/api/agent/dashboard/sections/SECTION_UUID/blocks/sub_total_month' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "block_type": "metric",
    "payload": {
      "block_key": "sub_total_month",
      "title": "月费合计",
      "value": 86.4,
      "label": "截至 2027-04-01",
      "unit": "S$",
      "delta_mom": 4.2
    }
  }'
```

### 旅行看板（`category: travel`）写入指南

复用同一套分区 / 区块 / `dashboard_writers` / 按 key upsert；**不**另开表或写入通道。owner 经 `PUT .../dashboard-access` 把 agent 加为 `travel` 写入人；迁移**不**预置写入人（空列表 → 一律 403）。

**隐私（强制）**

- 订票 / 订单号最多存 `ref_tail`（≤2 字符）或 `booked` 布尔；禁止完整 booking ref / PNR / confirmation。
- 禁止护照号、卡号、密码；禁用键名（`passport` / `booking_ref` / `pnr` / `password` / `card_number` 等）与护照形态 / 完整订票码 / ≥9 位连续数字 → 整包 `400`（`invalid payload`，不回显命中内容）。
- 证件块只允许状态枚举 `已备` / `未备` + 可选 `expiry_month`（`YYYY-MM`），不要号码。
- 时间：ISO 8601 **带显式偏移**（如 `2027-01-10T08:30+08:00`）+ IANA 时区名（如 `Asia/Kuala_Lumpur`）；写入方不必换算，前端按本地显示。
- 预算：仅金额（`estimate` / `actual` / `currency` / `per_person`）；**不**写银行看板（日后只读引用，永不交叉写入）。
- `travel_candidates` 仅展示比价；不触发下单或支付。

**区块与 `block_type`**

| block_key（可加 `travel_<trip>_` 前缀） | block_type | 要点 |
|---|---|---|
| `travel_overview` | `text` | `destinations[]`、`start_date` / `end_date`、`companions[]`（展示名）、`statuses[]`（`已订`/`待订`/`待定`）；倒计时由日期推导，不入库 |
| `travel_transport` | `list` | `legs[]`：`mode`、`service_number`、出发/到达时间+tz、航站楼、`ref_tail`、值机方式、行李、`status` |
| `travel_stays` | `list` | `stays[]`：名称、地址、入住/离店时间+tz、`ref_tail`、免费取消 + 截止 |
| `travel_itinerary` | `list` | `days[]` → `items[]`（sight/restaurant/reservation）+ 时间+tz + 交通备注 |
| `travel_documents` | `list` | `items[]`：passport/visa/e_arrival/insurance/other + `已备`/`未备` + 可选到期月 |
| `travel_budget` | `text` | `estimate` / `actual?` / `currency` / `per_person?` |
| `travel_todos` | `list` | `items[]`：`title`、`due?`、`done`、`kind`（book/check_in/…） |
| `travel_packing_emergency` | `text` | `packing[]`（label+done）、`emergency[]`（label+phone；电话须分隔以免触发 ≥9 位数字规则） |
| `travel_candidates` | `list` | `flights[]` / `hotels[]`：price、currency、notes、source |

FAKE 示例（upsert overview；勿用真实订票数据）：

```bash
curl -sS -X PUT 'https://nopaiseh.com/api/agent/dashboard/sections/SECTION_UUID/blocks/travel_overview' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "block_type": "text",
    "payload": {
      "block_key": "travel_overview",
      "title": "FAKE trip",
      "destinations": ["Kuala Lumpur"],
      "start_date": "2027-01-10",
      "end_date": "2027-01-14",
      "companions": ["Alex", "Sam"],
      "statuses": [
        { "label": "flight", "status": "已订" },
        { "label": "hotel", "status": "待订" }
      ]
    }
  }'
```

运输腿 FAKE（仅 `ref_tail`）：

```bash
curl -sS -X PUT 'https://nopaiseh.com/api/agent/dashboard/sections/SECTION_UUID/blocks/travel_transport' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "block_type": "list",
    "payload": {
      "block_key": "travel_transport",
      "legs": [{
        "mode": "flight",
        "service_number": "SQ321",
        "depart_at": "2027-01-10T08:30+08:00",
        "depart_tz": "Asia/Singapore",
        "arrive_at": "2027-01-10T09:35+08:00",
        "arrive_tz": "Asia/Kuala_Lumpur",
        "from_terminal": "T3",
        "to_terminal": "T1",
        "ref_tail": "7K",
        "booked": true,
        "check_in": "app",
        "baggage": "1x32kg",
        "status": "已订"
      }]
    }
  }'
```

### 银行区块字段（以 `bank-validation.ts` 为准）

金额一律 **number**（有限、±10_000_000）。`unit` 固定白名单 **`"S$" | "月"`**（常量 `BANK_UNITS`；禁止任意字符串）。

**progress**（`bank_prog_*`）必填：

| 字段 | 说明 |
|------|------|
| `block_key` | 须与路径/白名单一致 |
| `title` | 非空，≤标题上限 |
| `account_key` | 银行账户键枚举 |
| `kind` | `savings` \| `floor` \| `budget` \| `streak` \| `room` |
| `value` / `target` | 金额 |
| `unit` | `"S$"` 或 `"月"` |
| `progress` | number，≥ 0（可超过 100） |
| `due` | `YYYY-MM` |
| `status` | `on_track` \| `ahead` \| `behind` \| `no_target` |
| `status_text` | 字符串，≤40 |
| `milestones` | **必填数组**（可为 `[]`）；每项 `{ t, amount }`，最多 8 |
| `label` / `note` | 字符串（note ≤200） |
| `monthly_needed` | **仅当 `kind: "savings"` 时必填**；其他 kind 可省略 |

**bank_net**（metric）：**不接受 `title`**。必填 `block_key`、`value`、`cash_total`、`liab_total`、`label`、`unit`；且 `value` 必须等于 `cash_total - liab_total`（按分比较）。

**bank_todos** 列表项：`info` 若出现必须是 **boolean**（另有可选 `overdue` / `irreversible` boolean）。

**bank_ledger**：每月一条 JSON 字符串，单月最多约 200 行、JSON 最长 32k；隐私扫描对 ledger 月字符串亦按 32k 上限（其它嵌入 JSON 仍 10k）。

### 写接口 400 `issues`

zod 校验失败时返回：

```json
{
  "error": "invalid payload",
  "issues": [
    { "path": "title", "code": "unrecognized_keys", "message": "多余字段" }
  ]
}
```

- `path`：zod 点分路径；`unrecognized_keys` 会把多余键名拼进 path（如 `title`、`payload.foo`）。
- `code`：zod issue code（如 `unrecognized_keys`、`invalid_type`、`invalid_value`）。
- `message`：服务端固定中文（`多余字段` / `缺少必填字段` / `类型不对` / `不在允许的取值内` / `超出长度上限` / `格式不对` / 兜底 `校验未通过`）。**从不**回显 zod 默认文案，也不含 `received` / `input` / `expected` 或提交值。
- `issues` 最多 20 条。
- 隐私拦截（NRIC / 禁用键名 / 长数字串）仍只返回 `{ "error": "invalid payload" }`，不带 `issues`、不回显命中内容。

### POST `/api/agent/dashboard/sections` — 新建分区

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/dashboard/sections' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"category":"cpf","sort_order":0}'
```

成功：`201`，body 含 `section`（`agent_id` 固定为令牌所属姐妹）。非该分类写入人 / 未指定写入人 → `403`。

### PATCH `/api/agent/dashboard/sections/:id` — 更新分区

可改 `category` / `sort_order`。须为当前分类写入人；改 `category` 时亦须为目标分类写入人。否则 → `403`。

### POST `/api/agent/dashboard/blocks` — 新建区块

`block_type`：`headline` | `metric` | `progress` | `list` | `text` | `chart_series`。  
`payload` 按类型 + 分区分类校验（接口收明文，入库前加密）。须为该分区 `category` 的写入人。

可选字段 `payload.block_key`：须属于该分区 category 的白名单（见上）。未知值、分区不匹配或非字符串 → `400`（`invalid payload`）。同一 `section_id` 下每个 `block_key` 至多属于一个区块；POST 重复，或 PATCH 改到已被占用的 key → `409`（`conflict`，不回显 payload）。PATCH 保留本块自己的 key 允许。**改 payload 时要把 `block_key` 一起带上，否则原 key 会丢失**（整份 payload 替换，未写的字段不会保留）。

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/dashboard/blocks' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "section_id": "SECTION_UUID",
    "block_type": "headline",
    "sort_order": 0,
    "payload": { "text": "今天重点：把 CPF 投影对上。" }
  }'
```

银行 progress 块示例（FAKE；`milestones` 可为空数组；`kind: "savings"` 时须带 `monthly_needed`）：

```bash
curl -sS -X PUT 'https://nopaiseh.com/api/agent/dashboard/sections/SECTION_UUID/blocks/bank_prog_emergency' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "block_type": "progress",
    "payload": {
      "block_key": "bank_prog_emergency",
      "title": "FAKE emergency",
      "account_key": "gxs",
      "kind": "floor",
      "value": 100,
      "target": 50,
      "unit": "S$",
      "progress": 200,
      "due": "2026-12",
      "status": "ahead",
      "status_text": "超标",
      "milestones": [],
      "label": "FAKE",
      "note": "FAKE note"
    }
  }'
```

成功：`201`，body 含解密后的 `block`。

### PATCH `/api/agent/dashboard/blocks/:id` — 更新区块

须为该区块所属分区分类的写入人。可传 `block_type` / `sort_order` / `payload`。无 DELETE。  
改 `payload` 时要把 `block_key` 一起带上，否则原 key 会丢失。

### PUT `/api/agent/dashboard/sections/:id/blocks/:block_key` — 按 key upsert

存在则整份替换 `payload`（及 `block_type` / `sort_order`），不存在则创建。路径上的 `block_key` 必须属于该分区白名单；`payload.block_key` 若出现须与路径一致（可省略，由服务端注入）。鉴权（看板写入人）、校验、限流与 POST/PATCH 相同。成功：新建 `201`，替换 `200`。

```bash
curl -sS -X PUT 'https://nopaiseh.com/api/agent/dashboard/sections/SECTION_UUID/blocks/bank_acc_hsbc' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "block_type": "metric",
    "payload": {
      "block_key": "bank_acc_hsbc",
      "title": "FAKE HSBC",
      "role_tag": "薪资",
      "group": "hub",
      "value": 0,
      "label": "FAKE",
      "unit": "S$"
    }
  }'
```

### 所有者读取

登录后 `GET /api/dashboard`：返回 `headline`（无一行标题块时为 `""`，前端可回退默认文案）与 `sections[].blocks`（已解密）。**银行分区与 CPF 相同**：仅所有者会话可读，经 `(protected)` 布局 + `requireSession` / 通行密钥登录保护；agent Bearer **不能**读 dashboard。

---

## 日历事件

任意**未归档**专员均可创建日程（**无需**新的看板写入权限）。标题 / 备注走与 items 相同的应用层 AES-GCM 信封（AAD=`calendar_events:{id}:{column}:v{N}`）。  
编辑 / 软删除仅限**自己创建**的事件（条件更新 `id` + `agent_id` + `deleted_at IS NULL`）。DELETE = 软删除（写 `deleted_at`）。限流与鉴权同其他 Agent API（`resolveAgentFromRequest`，有效令牌 **60/分**）。

### POST `/api/agent/calendar/events` — 新建

```bash
curl -sS -X POST 'https://nopaiseh.com/api/agent/calendar/events' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "下周对账提醒",
    "notes": "核对银行看板余额",
    "starts_at": "2026-12-10T10:00:00.000Z",
    "ends_at": "2026-12-10T10:30:00.000Z",
    "all_day": false,
    "category": "bank"
  }'
```

字段（`.strict()`）：

| 字段 | 说明 |
|------|------|
| `title` | 必填，≤200 |
| `notes` | 可选，≤10000 |
| `starts_at` | 必填；ISO datetime（须带偏移） |
| `ends_at` | 可选 / `null`；≥ `starts_at`；跨度 ≤366 天 |
| `all_day` | 可选，默认 `false` |
| `category` | 可选；看板分类标签（规范化小写） |

成功：`201`，body 含解密后的 `event`。含疑似 NRIC / FIN 等隐私内容 → `400`。

### PATCH `/api/agent/calendar/events/:id` — 更新自己的事件

```bash
curl -sS -X PATCH 'https://nopaiseh.com/api/agent/calendar/events/EVENT_UUID' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"title":"改期后的标题","starts_at":"2026-12-11T09:00:00.000Z"}'
```

非己 / 已删 → `404`。

### DELETE `/api/agent/calendar/events/:id` — 软删除自己的事件

```bash
curl -sS -X DELETE 'https://nopaiseh.com/api/agent/calendar/events/EVENT_UUID' \
  -H 'Authorization: Bearer '"$SISTER_TOKEN"
```

成功：`{ "ok": true }`。非己 / 已删 → `404`。

阁主在登录会话下可读首页本周 / `/calendar` 本月（service client，范围限制，约 300 条上限），并可经 `/api/owner/calendar/events` 增改、软删**任意**事件（无需通行密钥 step-up）。

---

## 错误码速查

| 状态 | 含义 |
|------|------|
| 400 | 参数 / body 不合法 |
| 401 | 缺令牌、无效或已吊销 |
| 403 | 越权（如改他人事项 / 非看板写入人 / 未指定写入人） |
| 404 | 资源不存在 |
| 409 | 冲突（并发 / 条件不满足） |
| 422 | 敏感字段解密失败 |
| 429 | 限流 |
| 500 | 服务端错误（文案不含内部细节） |

## 令牌生命周期（所有者）

- 每个专员同时只有一个有效令牌（部分唯一索引 `agent_tokens_one_active_per_agent_uidx`）。
- 签发 / 吊销 / 改看板写入权：专员详情页「令牌」标签（`/agents/[id]?tab=tokens`）（每次操作重新验通行密钥）。
- 签发 `POST /api/owner/agents/:id/tokens`：通行密钥 step-up（`action=issue_agent_token`）。**签发即轮换**——同事务内吊销该专员当前有效令牌再插入新令牌；新令牌白名单**自动继承**该专员当前全部 `dashboard_writers`（请求里的 `categories` 可忽略）。响应 / 审计中的 `categories` 为新令牌实际范围；`revoked_token_ids` 为被轮换吊销的旧令牌（若有）。库中只存 SHA-256 哈希；响应永不返回 `token_hash`。
- 改名称 / alias：`PATCH /api/owner/agents/:id/tokens/:tokenId`（登录 + 同源，**无需**通行密钥；限流 + 审计 + IDOR）。`alias` 须 kebab-case 2–32；与其它未吊销令牌冲突 → 友好 `409`。
- 专员级看板写入权：`PUT /api/owner/agents/:id/dashboard-access`（step-up `action=set_agent_dashboard_access`，binding 绑定 `categories_hash` + `agent_id`）。勾选集合 = 最终写入权：整组替换 `dashboard_writers`，并同步该专员全部未吊销令牌的 `agent_token_dashboards`。未知分类（且非该专员已有旧 writers）→ `400`；校验在消费通行密钥挑战之前。
- `categories_hash`：对分类去重、排序、规范化后用 `\n` 连接再 SHA-256；空列表 = 空字符串的 SHA-256。发起 step-up 时服务端计算并写入 binding；应用时重算比对。
- 吊销写 `revoked_at`，不删行；吊销后立即 `401`。

## 看板写入人（所有者）

- 写入：`PUT /api/owner/agents/:id/dashboard-access`（勾选即最终权限；见上）。
- 列出：`GET /api/owner/dashboard/writers?category=`（可选按分类过滤；须登录会话；无 step-up）。
- 迁移回填（不硬编码 agent id）：
  - **普通分类**：把所有已拥有该分类分区的 agent 都加为写入人。
  - **`cpf` / `bank`**：只能回填一位——仅当恰好一个 agent 拥有 `cpf` 分区时，把它加为 `cpf` 与 `bank` 的写入人；否则两者都不回填（留空即拒写，须 owner 手工指定）。
  - **`travel` / `subscription`**：从不自动回填；须 owner 手工指定（空列表即拒写）。订阅不与 CPF/bank 耦合。
