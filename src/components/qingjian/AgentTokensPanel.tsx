"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useState, useTransition, type FormEvent } from "react";
import {
  DASHBOARD_CATEGORIES,
  isKnownDashboardCategory,
  normalizeDashboardCategories,
  normalizeDashboardCategory,
} from "@/lib/dashboard/category";
import type {
  AgentTokenListItem,
  AgentWithTokens,
} from "@/lib/owner-agent-tokens-types";
import {
  issueAgentTokenWithPasskey,
  patchAgentTokenMeta,
  PasskeyError,
  revokeAgentTokenWithPasskey,
  setAgentDashboardAccessWithPasskey,
} from "@/lib/ui/passkey-client";
import { categoryLabel } from "./dashboard/labels";
import { FingerprintIcon } from "./FingerprintIcon";

/** Client-safe canonicalize (avoid importing categories-hash → node:crypto). */
function canonicalizeCategories(categories: readonly string[]): string[] {
  return [...normalizeDashboardCategories(categories)].sort();
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      hour12: false,
      timeZone: "Asia/Singapore",
    });
  } catch {
    return iso;
  }
}

function sameCategorySet(a: readonly string[], b: readonly string[]): boolean {
  const left = canonicalizeCategories(a);
  const right = canonicalizeCategories(b);
  if (left.length !== right.length) return false;
  return left.every((v, i) => v === right[i]);
}

function CategoryChips({ categories }: { categories: string[] }) {
  if (categories.length === 0) {
    return <span className={"qj-role"}>无看板权限</span>;
  }
  return (
    <span className={"qj-tokenCats"}>
      {categories.map((c) => (
        <span key={c} className={`${"qj-chip"} ${"qj-chipNeutral"}`}>
          {categoryLabel(c)}
        </span>
      ))}
    </span>
  );
}

function TokenMetaEditor({
  agentId,
  token,
  disabled,
  onSaved,
  onError,
}: {
  agentId: string;
  token: AgentTokenListItem;
  disabled?: boolean;
  onSaved: () => void;
  onError: (msg: string) => void;
}) {
  const nameId = useId();
  const aliasId = useId();
  const [name, setName] = useState(token.name);
  const [alias, setAlias] = useState(token.alias ?? "");
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    onError("");
    const nextAlias = alias.trim() === "" ? null : alias.trim();
    startTransition(async () => {
      try {
        await patchAgentTokenMeta({
          agentId,
          tokenId: token.id,
          name: name.slice(0, 64),
          alias: nextAlias,
        });
        onSaved();
      } catch (err) {
        if (err instanceof PasskeyError) {
          onError(err.message || "保存失败");
          return;
        }
        onError("保存失败，请重试");
      }
    });
  }

  return (
    <form className={"qj-form qj-tokenMetaForm"} onSubmit={onSubmit}>
      <div className={"qj-tokenMetaGrid"}>
        <div className={"qj-field"}>
          <label htmlFor={nameId} className={"qj-label"}>
            名称
          </label>
          <input
            id={nameId}
            className={"qj-input"}
            value={name}
            maxLength={64}
            disabled={disabled || pending}
            onChange={(e) => setName(e.target.value)}
            placeholder="可选显示名"
          />
        </div>
        <div className={"qj-field"}>
          <label htmlFor={aliasId} className={"qj-label"}>
            alias
          </label>
          <input
            id={aliasId}
            className={"qj-input"}
            value={alias}
            maxLength={32}
            disabled={disabled || pending}
            onChange={(e) => setAlias(e.target.value)}
            placeholder="kebab-case，2–32"
            pattern="^([a-z0-9]+(?:-[a-z0-9]+)*)?$"
          />
        </div>
      </div>
      <div className={"qj-actions"}>
        <button
          type="submit"
          className={`${"qj-btn"} ${"qj-btnNowrap"}`}
          disabled={disabled || pending}
        >
          <span className={"qj-btnRow"}>保存名称与 alias</span>
        </button>
      </div>
    </form>
  );
}

function DashboardAccessEditor({
  agentId,
  initialCategories,
  hasActiveToken,
  disabled,
  onSaved,
  onError,
}: {
  agentId: string;
  initialCategories: string[];
  hasActiveToken: boolean;
  disabled?: boolean;
  onSaved: (categories: string[]) => void;
  onError: (msg: string) => void;
}) {
  const [selected, setSelected] = useState<string[]>(() =>
    canonicalizeCategories(initialCategories),
  );
  const [baseline, setBaseline] = useState<string[]>(() =>
    canonicalizeCategories(initialCategories),
  );
  const [savedHint, setSavedHint] = useState("");
  const [pending, startTransition] = useTransition();

  const legacyCategories = useMemo(
    () =>
      canonicalizeCategories(
        selected.filter((c) => !isKnownDashboardCategory(c)),
      ),
    [selected],
  );

  const dirty = !sameCategorySet(selected, baseline);

  function toggleKnown(cat: string) {
    const needle = normalizeDashboardCategory(cat);
    setSavedHint("");
    setSelected((prev) => {
      if (prev.includes(needle)) {
        return prev.filter((c) => c !== needle);
      }
      return canonicalizeCategories([...prev, needle]);
    });
  }

  function removeLegacy(cat: string) {
    const needle = normalizeDashboardCategory(cat);
    setSavedHint("");
    setSelected((prev) => prev.filter((c) => c !== needle));
  }

  function onSave() {
    onError("");
    setSavedHint("");
    if (
      selected.length === 0 &&
      baseline.length > 0 &&
      typeof window !== "undefined" &&
      !window.confirm(
        "取消全部分类后，该专员所有看板写入将立即失效。确定保存？",
      )
    ) {
      return;
    }
    startTransition(async () => {
      try {
        const result = await setAgentDashboardAccessWithPasskey({
          agentId,
          categories: selected,
        });
        const next = canonicalizeCategories(result.categories);
        setSelected(next);
        setBaseline(next);
        setSavedHint("已保存");
        onSaved(next);
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          onError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError) {
          onError(err.message || "保存看板权限失败");
          return;
        }
        onError("保存看板权限失败，请重试");
      }
    });
  }

  return (
    <section
      className={"qj-dashboardAccess"}
      aria-labelledby={`dash-access-title-${agentId}`}
    >
      <h3 id={`dash-access-title-${agentId}`} className={"qj-keyCardTitle"}>
        看板写入权限
      </h3>
      {!hasActiveToken ? (
        <p className={"qj-listHint"}>
          尚无有效令牌。现在勾选会先登记写入权；之后签发的新令牌自动继承，无需再选。
        </p>
      ) : null}
      <div className={"qj-dashAccessGrid"} role="group" aria-label="看板分类">
        {DASHBOARD_CATEGORIES.map((cat) => {
          const checked = selected.includes(cat);
          const id = `dash-access-${agentId}-${cat}`;
          return (
            <label
              key={cat}
              htmlFor={id}
              className={`${"qj-dashAccessTile"}${checked ? ` ${"qj-dashAccessTileOn"}` : ""}`}
            >
              <input
                id={id}
                type="checkbox"
                checked={checked}
                disabled={disabled || pending}
                onChange={() => toggleKnown(cat)}
              />
              <span className={"qj-dashAccessCheck"} aria-hidden="true">
                {checked ? "✓" : ""}
              </span>
              <span className={"qj-dashAccessLabel"}>{categoryLabel(cat)}</span>
            </label>
          );
        })}
      </div>
      {legacyCategories.length > 0 ? (
        <div className={"qj-dashAccessLegacy"}>
          <p className={"qj-listHint"}>旧分类（不在当前清单；保存时保留，可单独移除）</p>
          <ul className={"qj-dashAccessLegacyList"}>
            {legacyCategories.map((cat) => (
              <li key={cat} className={"qj-dashAccessLegacyItem"}>
                <span>{categoryLabel(cat)}</span>
                <button
                  type="button"
                  className={`${"qj-btn"} ${"qj-btnGhost"} ${"qj-btnNowrap"}`}
                  disabled={disabled || pending}
                  aria-label={`移除旧分类 ${categoryLabel(cat)}`}
                  onClick={() => removeLegacy(cat)}
                >
                  <span className={"qj-btnRow"}>移除</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {dirty ? (
        <p className={"qj-listHint"} role="status">
          有未保存的改动
        </p>
      ) : null}
      <p className={"qj-listHint"} aria-live="polite">
        {savedHint}
      </p>
      <div className={"qj-actions"}>
        <button
          type="button"
          className={`${"qj-btn"} ${"qj-btnNowrap"}`}
          disabled={disabled || pending || !dirty}
          onClick={onSave}
        >
          <span className={"qj-btnRow"}>
            <FingerprintIcon />
            保存看板权限
          </span>
          <span className={"qj-btnHint"}>需通行密钥确认</span>
        </button>
      </div>
    </section>
  );
}

export function AgentTokensPanel({
  initialAgents,
  agentId,
  writerCategories = [],
}: {
  initialAgents: AgentWithTokens[];
  /** 若提供，只显示该专员的令牌（不展示其它专员）。 */
  agentId?: string;
  /** 该专员当前 writers 分类（含可能的旧分类）。 */
  writerCategories?: string[];
}) {
  const router = useRouter();

  const agents = agentId
    ? initialAgents.filter((a) => a.id === agentId)
    : initialAgents;

  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string>("");
  const [issuedToken, setIssuedToken] = useState<{
    token: string;
    agentSlug: string;
    idSuffix: string;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  function refresh() {
    router.refresh();
  }

  function onIssue(targetAgentId: string, hasActiveToken: boolean) {
    setError(null);
    setCopyStatus("");
    setIssuedToken(null);
    if (hasActiveToken) {
      const ok =
        typeof window === "undefined" ||
        window.confirm(
          "签发新令牌会立即吊销当前令牌。确定继续？",
        );
      if (!ok) return;
    }
    startTransition(async () => {
      try {
        const result = await issueAgentTokenWithPasskey({
          agentId: targetAgentId,
        });
        setIssuedToken({
          token: result.token,
          agentSlug: result.agent_slug,
          idSuffix: result.id_suffix,
        });
        refresh();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError) {
          setError(err.message || "发令牌失败，请重试");
          return;
        }
        setError("发令牌失败，请重试");
      }
    });
  }

  function onRevoke(targetAgentId: string, tokenId: string) {
    setError(null);
    startTransition(async () => {
      try {
        await revokeAgentTokenWithPasskey({
          agentId: targetAgentId,
          tokenId,
        });
        refresh();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setError("已取消通行密钥验证");
          return;
        }
        setError("吊销失败，请重试");
      }
    });
  }

  async function copyToken(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setCopyStatus("已复制令牌");
    } catch {
      setCopyStatus("");
      setError("复制失败，请手动选中复制");
    }
  }

  return (
    <div className={"qj-tokenPanel"}>
      <p className={"qj-listHint"}>
        每个专员同时只有一个有效令牌。发令牌 / 吊销 / 改看板权限均需重新验证通行密钥。改名称与
        alias 不需通行密钥。明文令牌只显示一次。有效写入权限 = 专员 writers ∩
        令牌白名单；新令牌自动继承当前写入权。已吊销令牌不展示。
      </p>

      {error ? (
        <p className={`${"qj-banner"} ${"qj-bannerError"}`} role="alert">
          {error}
        </p>
      ) : null}

      {issuedToken ? (
        <div className={`${"qj-banner"} ${"qj-keyCard"}`} role="status">
          <p>
            已为 <b>{issuedToken.agentSlug}</b> 签发令牌（…{issuedToken.idSuffix}
            ）。关闭后无法再看。
          </p>
          <p>
            <code className={"qj-tokenOnce"}>{issuedToken.token}</code>
          </p>
          <div className={"qj-actions"}>
            <button
              type="button"
              className={"qj-btn"}
              onClick={() => void copyToken(issuedToken.token)}
            >
              <span className={"qj-btnRow"}>复制令牌</span>
            </button>
            <button
              type="button"
              className={`${"qj-btn"} ${"qj-btnGhost"}`}
              onClick={() => {
                setIssuedToken(null);
                setCopyStatus("");
              }}
            >
              <span className={"qj-btnRow"}>关闭</span>
            </button>
          </div>
          <p className={"qj-visuallyHidden"} aria-live="polite">
            {copyStatus}
          </p>
          {copyStatus ? (
            <p className={"qj-copyStatus"} aria-hidden="true">
              {copyStatus}
            </p>
          ) : null}
        </div>
      ) : null}

      {agents.length === 0 ? (
        <p className={"qj-empty"}>暂无专员令牌资料</p>
      ) : (
        agents.map((agent) => {
          // After migration agent_tokens_one_active_per_agent_uidx, each agent
          // has at most one non-revoked token; slice is a defensive display cap.
          const activeTokens = agent.tokens.slice(0, 1);
          const hasActiveToken = activeTokens.length > 0;
          return (
            <div key={agent.id} className={"qj-tokenAgentBlock"}>
              {!agentId ? (
                <div className={"qj-itemHead"}>
                  <span className={"qj-itemTitle"}>
                    {agent.name}{" "}
                    <span className={"qj-role"}>({agent.slug})</span>
                  </span>
                </div>
              ) : null}

              <DashboardAccessEditor
                key={`dash-access-${agent.id}-${canonicalizeCategories(writerCategories).join("|")}`}
                agentId={agent.id}
                initialCategories={writerCategories}
                hasActiveToken={hasActiveToken}
                disabled={pending}
                onSaved={() => refresh()}
                onError={(msg) => setError(msg || null)}
              />

              {activeTokens.length === 0 ? (
                <p className={"qj-listHint"}>尚无有效令牌</p>
              ) : (
                <ul className={"qj-keyCardList"}>
                  {activeTokens.map((t) => (
                    <li key={t.id} className={"qj-keyCard"}>
                      <div className={"qj-keyCardHead"}>
                        <div>
                          <p className={"qj-keyCardTitle"}>
                            {t.name || "未命名令牌"}
                          </p>
                          <p className={"qj-keyCardMeta"}>
                            {t.alias ? (
                              <span className={"qj-role"}>@{t.alias}</span>
                            ) : (
                              <span className={"qj-role"}>无 alias</span>
                            )}
                            <span>…{t.id_suffix}</span>
                            <span>创建 {formatWhen(t.created_at)}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          className={`${"qj-btn"} ${"qj-btnDanger"} ${"qj-btnNowrap"}`}
                          disabled={pending}
                          onClick={() => onRevoke(agent.id, t.id)}
                        >
                          <span className={"qj-btnRow"}>
                            <FingerprintIcon />
                            吊销
                          </span>
                        </button>
                      </div>
                      <div className={"qj-tokenRowMeta"}>
                        <CategoryChips categories={t.categories} />
                      </div>
                      <TokenMetaEditor
                        agentId={agent.id}
                        token={t}
                        disabled={pending}
                        onSaved={refresh}
                        onError={(msg) => setError(msg || null)}
                      />
                    </li>
                  ))}
                </ul>
              )}

              <section
                className={"qj-keyCard qj-issueCard"}
                aria-labelledby={`issue-title-${agent.id}`}
              >
                <h3 id={`issue-title-${agent.id}`} className={"qj-keyCardTitle"}>
                  签发新令牌
                </h3>
                <p className={"qj-listHint"}>
                  新令牌自动继承当前看板写入权
                  {hasActiveToken
                    ? "。签发新令牌会立即吊销当前令牌。"
                    : "。"}
                </p>
                <div className={"qj-actions"}>
                  <button
                    type="button"
                    className={`${"qj-btn"} ${"qj-btnNowrap"}`}
                    disabled={pending}
                    onClick={() => onIssue(agent.id, hasActiveToken)}
                  >
                    <span className={"qj-btnRow"}>
                      <FingerprintIcon />
                      {hasActiveToken ? "轮换令牌" : "发令牌"}
                    </span>
                    <span className={"qj-btnHint"}>需通行密钥确认</span>
                  </button>
                </div>
              </section>
            </div>
          );
        })
      )}
    </div>
  );
}
