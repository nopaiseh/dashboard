/** 客户端/服务端共用的所有者令牌列表类型（无 server-only）。 */

export interface AgentTokenListItem {
  id: string;
  id_suffix: string;
  name: string;
  alias: string | null;
  created_at: string;
  revoked_at: string | null;
  /** Normalized dashboard categories this token may write. */
  categories: string[];
}

export interface AgentWithTokens {
  id: string;
  slug: string;
  name: string;
  area: string;
  bot_id: string | null;
  created_at: string;
  archived_at: string | null;
  sort_order: number | null;
  tokens: AgentTokenListItem[];
}
