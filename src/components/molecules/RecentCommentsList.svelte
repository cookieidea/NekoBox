<script lang="ts">
/**
 * 最近评论列表：从 Waline 的 `/api/comment?type=recent` 拉取全站最新评论。
 *
 * 只取纯文本摘要——Waline 的 comment 字段是 HTML（段落、链接、表情 img），
 * 侧栏空间小，剥成文本比塞富文本更稳，也不会把评论里的图片带进来撑高卡片。
 */

import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

interface Props {
	/** Waline 服务端地址，末尾不带斜杠 */
	serverURL: string;
	/** 最多展示几条 */
	limit: number;
	/** 摘要最大字符数 */
	excerptLength: number;
}

let { serverURL, limit, excerptLength }: Props = $props();

interface WalineRecentComment {
	id?: number | string;
	objectId?: number | string;
	nick?: string;
	comment?: string;
	orig?: string;
	time?: number;
	createdAt?: string;
	url?: string;
}

interface Item {
	key: string;
	nick: string;
	text: string;
	href: string;
}

let items = $state<Item[]>([]);
let status = $state<"loading" | "ready" | "error">("loading");

/** HTML → 单行纯文本 */
function toPlainText(html: string): string {
	if (!html) return "";
	const parsed = new DOMParser().parseFromString(html, "text/html");
	return (parsed.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

function truncate(text: string, max: number): string {
	if (text.length <= max) return text;
	return `${text.slice(0, max).trimEnd()}…`;
}

async function load(): Promise<void> {
	try {
		// 多拉一些：可能有空评论或已被折叠的条目，最终只留 limit 条
		const count = Math.max(limit * 3, 10);
		const response = await fetch(
			`${serverURL}/api/comment?type=recent&count=${count}`,
		);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const payload: { data?: WalineRecentComment[] } = await response.json();
		const rows = Array.isArray(payload.data) ? payload.data : [];
		const next: Item[] = [];
		for (const row of rows) {
			const text = truncate(
				toPlainText(row.comment ?? row.orig ?? ""),
				excerptLength,
			);
			if (!text) continue;
			const anchor = String(row.objectId ?? row.id ?? "");
			const page = row.url || "/";
			next.push({
				key: `${anchor}-${row.time ?? row.createdAt ?? next.length}`,
				nick: (row.nick ?? "").trim(),
				text,
				href: anchor ? `${page}#${anchor}` : page,
			});
			if (next.length >= limit) break;
		}
		items = next;
		status = "ready";
	} catch {
		status = "error";
	}
}

load();
</script>

{#if status === "loading"}
	<ul class="recent-comments" aria-busy="true">
		{#each [0, 1, 2] as placeholder (placeholder)}
			<li class="recent-comments__skeleton" aria-hidden="true"></li>
		{/each}
	</ul>
{:else if status === "error"}
	<p class="recent-comments__hint">{i18n(I18nKey.recentCommentsError)}</p>
{:else if items.length === 0}
	<p class="recent-comments__hint">{i18n(I18nKey.recentCommentsEmpty)}</p>
{:else}
	<ul class="recent-comments">
		{#each items as item (item.key)}
			<li>
				<a class="recent-comments__item" href={item.href}>
					{#if item.nick}
						<span class="recent-comments__nick">{item.nick}</span>
					{/if}
					<span class="recent-comments__text">{item.text}</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.recent-comments {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.recent-comments__item {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.5rem 0.625rem;
		border-radius: var(--shape-corner-m);
		background: var(--btn-regular-bg);
		transition: background var(--m3e-duration-short) var(--m3e-easing-standard);
	}

	.recent-comments__item:hover {
		background: var(--btn-regular-bg-hover);
	}

	.recent-comments__nick {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--btn-content);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.recent-comments__text {
		font-size: 0.8125rem;
		line-height: 1.5;
		color: var(--on-surface-variant);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.recent-comments__hint {
		margin: 0;
		font-size: 0.8125rem;
		color: var(--on-surface-variant);
	}

	.recent-comments__skeleton {
		height: 2.5rem;
		border-radius: var(--shape-corner-m);
		background: var(--btn-regular-bg);
		animation: recent-comments-pulse 1.4s var(--m3e-easing-standard) infinite;
	}

	@keyframes recent-comments-pulse {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.5;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.recent-comments__skeleton {
			animation: none;
		}
		.recent-comments__item {
			transition: none;
		}
	}
</style>
