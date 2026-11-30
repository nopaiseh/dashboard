"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import type {
  AgentTokenListItem,
  AgentWithTokens,
} from "@/lib/owner-agent-tokens-types";
import {
  issueAgentTokenWithPasskey,
  patchAgentTokenMeta,
  PasskeyError,
  revokeAgentTokenWithPasskey,
  updateAgentTokenScopesWithPasskey,
} from "@/lib/ui/passkey-client";
import { FingerprintIcon } from "./FingerprintIcon";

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

function CategoryChips({ categories }: { categories: string[] }) {
  if (categories.length === 0) {
    return <span className={"qj-role"}>无看板权限</span>;
  }
  return (
    <span className={"qj-tokenCats"}>
      {categories.map((c) => (
        <span key={c} className={`${"qj-chip"} ${"qj-chipNeutral"}`}>
          {c}
        </span>
      ))}
    </span>
  );
}

function CategoryChecklist({
  available,
  selected,
  onChange,
  disabled,
  name,
}: {
  available: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  name: string;
}) {
  if (available.length === 0) {
    return (
      <p className={"qj-listHint"}>该专员尚无看板写入人分类，签发后令牌无法写看板。</p>
    );
  }
  return (
    <fieldset className={"qj-field qj-tokenCatField"} disabled={disabled}>
      <legend className={"qj-label"}>看板权限（可多选；不选则全部拒绝）</legend>
      <div className={"qj-tokenCatList"}>
        {available.map((cat) => {
          const checked = selected.includes(cat);
          const id = `${name}-${cat}`;
          return (
            <label key={cat} htmlFor={id} className={"qj-tokenCatOption"}>
              <input
                id={id}
                type="checkbox"
                checked={checked}
                onChange={() => {
                  if (checked) {
                    onChange(selected.filter((c) => c !== cat));
                  } else {
                    onChange([...selected, cat].sort((a, b) => a.localeCompare(b)));
                  }
                }}
              />
              <span>{cat}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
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
          alias（小写 kebab-case，2–32）
        </label>
        <input
          id={aliasId}
          className={"qj-input"}
          value={alias}
          maxLength={32}
          disabled={disabled || pending}
          onChange={(e) => setAlias(e.target.value)}
          placeholder="可选，如 bank-writer"
          pattern="^([a-z0-9]+(?:-[a-z0-9]+)*)?$"
        />
      </div>
      <div className={"qj-actions"}>
        <button
          type="submit"
          className={"qj-btn"}
          disabled={disabled || pending}
        >
          <span className={"qj-btnRow"}>保存名称 / alias</span>
        </button>
      </div>
    </form>
  );
}

function TokenScopesEditor({
  agentId,
  token,
  writerCategories,
  disabled,
  onSaved,
  onError,
}: {
  agentId: string;
  token: AgentTokenListItem;
  writerCategories: string[];
  disabled?: boolean;
  onSaved: () => void;
  onError: (msg: string) => void;
}) {
  const [selected, setSelected] = useState<string[]>(token.categories);
  const [pending, startTransition] = useTransition();

  function onSave() {
    onError("");
    startTransition(async () => {
      try {
        await updateAgentTokenScopesWithPasskey({
          agentId,
          tokenId: token.id,
          categories: selected,
        });
        onSaved();
      } catch (err) {
        if (err instanceof Error && err.name === "NotAllowedError") {
          onError("已取消通行密钥验证");
          return;
        }
        if (err instanceof PasskeyError) {
          onError(err.message || "更新看板权限失败");
          return;
        }
        onError("更新看板权限失败，请重试");
      }
    });
  }

  return (
    <div className={"qj-tokenScopes"}>
      <CategoryChecklist
        available={writerCategories}
        selected={selected}
        onChange={setSelected}
        disabled={disabled || pending}
        name={`scope-${token.id}`}
      />
      <div className={"qj-actions"}>
        <button
          type="button"
          className={"qj-btn"}
          disabled={disabled || pending}
          onClick={onSave}
        >
          <span className={"qj-btnRow"}>
            <FingerprintIcon />
            保存看板权限
          </span>
          <span className={"qj-btnHint"}>需通行密钥确认</span>
        </button>
      </div>
    </div>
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
  /** 该专员可作为写入人的看板分类（用于签发 / 改白名单勾选）。 */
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
  const [revokePrevious, setRevokePrevious] = useState(true);
  const [issueCategories, setIssueCategories] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  function refresh() {
    router.refresh();
  }

  function onIssue(targetAgentId: string) {
    setError(null);
    setCopyStatus("");
    setIssuedToken(null);
    startTransition(async () => {
      try {
        const result = await issueAgentTokenWithPasskey({
          agentId: targetAgentId,
          revokePrevious,
          categories: issueCategories,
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
    <div>
      <p className={"qj-listHint"}>
        发令牌 / 吊销 / 改看板权限均需重新验证通行密钥。改名称与 alias
        不需通行密钥。明文令牌只显示一次。有效写入权限 = 专员 writers ∩
        令牌白名单。
      </p>

      {error ? (
        <p className={`${"qj-banner"} ${"qj-bannerError"}`} role="alert">
          {error}
        </p>
      ) : null}

      {issuedToken ? (
        <div className={`${"qj-banner"}`} role="status">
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

      <label className={"qj-field"}>
        <span className={"qj-label"}>
          <input
            type="checkbox"
            checked={revokePrevious}
            onChange={(e) => setRevokePrevious(e.target.checked)}
            disabled={pending}
          />{" "}
          发新令牌时同时吊销该专员旧令牌（默认开启）
        </span>
      </label>

      <CategoryChecklist
        available={writerCategories}
        selected={issueCategories}
        onChange={setIssueCategories}
        disabled={pending}
        name="issue-cats"
      />

      {agents.length === 0 ? (
        <p className={"qj-empty"}>暂无专员令牌资料</p>
      ) : (
        <ul className={"qj-list"}>
          {agents.map((agent) => (
            <li key={agent.id} className={"qj-item"}>
              {!agentId ? (
                <div className={"qj-itemHead"}>
                  <span className={"qj-itemTitle"}>
                    {agent.name}{" "}
                    <span className={"qj-role"}>({agent.slug})</span>
                  </span>
                </div>
              ) : (
                <div className={"qj-itemFoot"}>
                  <span className={"qj-role"}>{agent.slug}</span>
                  {agent.area ? <span>{agent.area}</span> : null}
                  {agent.bot_id ? <span>bot: {agent.bot_id}</span> : null}
                </div>
              )}
              {!agentId ? (
                <div className={"qj-itemFoot"}>
                  <span>{agent.area || "—"}</span>
                  {agent.bot_id ? <span>bot: {agent.bot_id}</span> : null}
                </div>
              ) : null}
              {agent.tokens.length === 0 ? (
                <p className={"qj-listHint"}>尚无令牌</p>
              ) : (
                <ul className={"qj-tokenList"}>
                  {agent.tokens.map((t) => (
                    <li key={t.id} className={"qj-tokenRow"}>
                      <div className={"qj-tokenRowHead"}>
                        <span>
                          {t.name ? (
                            <>
                              <b>{t.name}</b>{" "}
                            </>
                          ) : null}
                          {t.alias ? (
                            <span className={"qj-role"}>@{t.alias}</span>
                          ) : null}{" "}
                          …{t.id_suffix} · 创建 {formatWhen(t.created_at)} ·{" "}
                          {t.revoked_at
                            ? `已吊销 ${formatWhen(t.revoked_at)}`
                            : "有效"}
                        </span>
                        {!t.revoked_at ? (
                          <button
                            type="button"
                            className={`${"qj-btn"} ${"qj-btnDanger"} ${"qj-btnCompact"}`}
                            disabled={pending}
                            onClick={() => onRevoke(agent.id, t.id)}
                          >
                            <span className={"qj-btnRow"}>
                              <FingerprintIcon />
                              吊销
                            </span>
                          </button>
                        ) : null}
                      </div>
                      <div className={"qj-tokenRowMeta"}>
                        <CategoryChips categories={t.categories} />
                      </div>
                      {!t.revoked_at ? (
                        <>
                          <TokenMetaEditor
                            agentId={agent.id}
                            token={t}
                            disabled={pending}
                            onSaved={refresh}
                            onError={(msg) => setError(msg || null)}
                          />
                          <TokenScopesEditor
                            agentId={agent.id}
                            token={t}
                            writerCategories={writerCategories}
                            disabled={pending}
                            onSaved={refresh}
                            onError={(msg) => setError(msg || null)}
                          />
                        </>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              <div className={"qj-actions"}>
                <button
                  type="button"
                  className={"qj-btn"}
                  disabled={pending}
                  onClick={() => onIssue(agent.id)}
                >
                  <span className={"qj-btnRow"}>
                    <FingerprintIcon />
                    发令牌
                  </span>
                  <span className={"qj-btnHint"}>需通行密钥确认</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
