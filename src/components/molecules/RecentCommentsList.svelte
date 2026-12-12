<script lang="ts">
/**
 * 最近评论列表：从 Waline 的 `/api/comment?type=recent` 拉取全站最新评论。
 *
 * 每条包含头像、昵称、相对时间、来源分类与纯文本摘要；正文只取文本，
 * 不保留 HTML 与表情图片——侧栏空间有限，富文本会把卡片撑高。
 *
 * 点击行为：同页时阻止默认跳转，平滑滚动到目标评论并短暂高亮；
 * 跨页时把目标 id 写进 sessionStorage，落地页轮询等待评论渲染后定位。
 */

import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { onMount } from "svelte";

interface Props {
	/** Waline 服务端地址，末尾不带斜杠 */
	serverURL: string;
	/** 最多展示几条 */
	limit: number;
	/** 摘要最大字符数 */
	excerptLength: number;
	/** 过滤博主本人的评论 */
	excludeAdmin: boolean;
	/** 博主昵称，用于按昵称识别站长评论 */
	ownerName: string;
}

let { serverURL, limit, excerptLength, excludeAdmin, ownerName }: Props =
	$props();

interface WalineRecentComment {
	id?: number | string;
	objectId?: number | string;
	nick?: string;
	avatar?: string;
	comment?: string;
	orig?: string;
	time?: number;
	createdAt?: string;
	url?: string;
	label?: string;
	type?: string;
	user_id?: number | null;
}

interface Item {
	key: string;
	nick: string;
	avatar: string;
	text: string;
	source: string;
	time: number;
	path: string;
	anchor: string;
}

const TARGET_KEY = "shirone:recent-comment-target";
const HIGHLIGHT_CLASS = "recent-comments__target";

/** 无头像时的内置占位（纯矢量，无网络请求） */
const FALLBACK_AVATAR =
	"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2394a3b8'%3E%3Cpath d='M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4Z'/%3E%3C/svg%3E";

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

/** URL → 纯路径（去掉协议、域名、查询串与 hash） */
function toPath(raw: string): string {
	if (!raw) return "/";
	try {
		if (/^https?:\/\//u.test(raw)) return new URL(raw).pathname || "/";
	} catch {
		// 非法 URL 退回原字符串，下面的清理逻辑仍能兜住
	}
	return raw.split("#")[0].split("?")[0] || "/";
}

function sourceLabel(path: string): string {
	const clean = path.replace(/\/+$/u, "") || "/";
	if (clean.startsWith("/posts")) return i18n(I18nKey.recentCommentsSourcePost);
	if (clean.startsWith("/guestbook")) return i18n(I18nKey.guestbook);
	if (clean.startsWith("/moments")) return i18n(I18nKey.moments);
	if (clean.startsWith("/albums")) return i18n(I18nKey.albums);
	if (clean.startsWith("/devices")) return i18n(I18nKey.devices);
	if (clean.startsWith("/projects")) return i18n(I18nKey.projects);
	if (clean.startsWith("/friends")) return i18n(I18nKey.friends);
	if (clean.startsWith("/games")) return i18n(I18nKey.games);
	if (clean.startsWith("/about")) return i18n(I18nKey.about);
	return i18n(I18nKey.recentCommentsSourceOther);
}

/** 时间戳归一化到毫秒（Waline 的 time 是毫秒，兼容秒级输入） */
function toMillis(
	value: number | undefined,
	fallback: string | undefined,
): number {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		return value < 1e12 ? value * 1000 : value;
	}
	if (fallback) {
		const parsed = Date.parse(fallback);
		if (Number.isFinite(parsed)) return parsed;
	}
	return 0;
}

function relativeTime(ms: number): string {
	if (!ms) return "";
	const minutes = Math.floor((Date.now() - ms) / 60_000);
	if (minutes < 1) return i18n(I18nKey.recentCommentsJustNow);
	if (minutes < 60)
		return i18n(I18nKey.recentCommentsMinutesAgo).replace(
			"{n}",
			String(minutes),
		);
	const hours = Math.floor(minutes / 60);
	if (hours < 24)
		return i18n(I18nKey.recentCommentsHoursAgo).replace("{n}", String(hours));
	const days = Math.floor(hours / 24);
	return i18n(I18nKey.recentCommentsDaysAgo).replace("{n}", String(days));
}

/**
 * 站长评论判定，四项任一命中：
 * 1. `type === "administrator"`（Waline 标记的博主回复）
 * 2. `user_id === 1`（首个注册用户即管理员）
 * 3. `label` 带 admin / administrator / 管理员 / 站长
 * 4. 昵称与 `ownerName` 完全一致
 */
function isAdminComment(row: WalineRecentComment): boolean {
	if (row.type === "administrator") return true;
	if (row.user_id === 1) return true;
	if (/admin|administrator|管理员|站长/iu.test(row.label ?? "")) return true;
	const nick = (row.nick ?? "").trim();
	return Boolean(ownerName) && nick === ownerName;
}

function highlight(element: Element): void {
	element.classList.add(HIGHLIGHT_CLASS);
	window.setTimeout(() => element.classList.remove(HIGHLIGHT_CLASS), 2200);
}

/** 在目标页等待评论渲染后滚动到锚点；Waline 是懒加载，需要轮询 */
function revealPendingTarget(): void {
	let target = "";
	try {
		target = sessionStorage.getItem(TARGET_KEY) ?? "";
		sessionStorage.removeItem(TARGET_KEY);
	} catch {
		return;
	}
	if (!target) return;
	const deadline = Date.now() + 15_000;
	const tick = window.setInterval(() => {
		const element =
			document.getElementById(target) ??
			document.querySelector(`[data-id="${target}"]`);
		if (element) {
			window.clearInterval(tick);
			element.scrollIntoView({ behavior: "smooth", block: "center" });
			highlight(element);
			return;
		}
		if (Date.now() > deadline) window.clearInterval(tick);
	}, 400);
}

function handleClick(event: MouseEvent, item: Item): void {
	try {
		sessionStorage.setItem(TARGET_KEY, item.anchor);
	} catch {
		// 隐私模式下不可用，退化为普通跳转
	}
	const current = (window.location.pathname.replace(/\/+$/u, "") || "/").trim();
	const target = (item.path.replace(/\/+$/u, "") || "/").trim();
	if (!item.anchor || current !== target) return;

	const element =
		document.getElementById(item.anchor) ??
		document.querySelector(`[data-id="${item.anchor}"]`);
	if (!element) return;
	event.preventDefault();
	element.scrollIntoView({ behavior: "smooth", block: "center" });
	highlight(element);
	window.history.pushState(null, "", `#${item.anchor}`);
}

async function load(): Promise<void> {
	try {
		// 需要排除站长时多拉一些，过滤后仍能凑满 limit
		const count = Math.max(limit * (excludeAdmin ? 4 : 2), 12);
		const response = await fetch(
			`${serverURL}/api/comment?type=recent&count=${count}`,
		);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const payload: { data?: WalineRecentComment[] } = await response.json();
		const rows = Array.isArray(payload.data) ? payload.data : [];
		const next: Item[] = [];
		for (const row of rows) {
			if (excludeAdmin && isAdminComment(row)) continue;
			const text = truncate(
				toPlainText(row.comment ?? row.orig ?? ""),
				excerptLength,
			);
			if (!text) continue;
			const path = toPath(row.url ?? "/");
			const anchor = String(row.objectId ?? row.id ?? "");
			const time = toMillis(row.time, row.createdAt);
			next.push({
				key: `${anchor || path}-${time}`,
				nick: (row.nick ?? "").trim(),
				avatar: (row.avatar ?? "").trim() || FALLBACK_AVATAR,
				text,
				source: sourceLabel(path),
				time,
				path,
				anchor,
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

// 从别的页面点进来的：等评论渲染后定位
onMount(() => {
	revealPendingTarget();
});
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
				<a
					class="recent-comments__item"
					href={`${item.path}#${item.anchor}`}
					onclick={(event) => handleClick(event, item)}
				>
					<img
						class="recent-comments__avatar"
						src={item.avatar}
						alt=""
						loading="lazy"
						decoding="async"
						onerror={(event) => {
							const image = event.currentTarget as HTMLImageElement;
							if (image.src !== FALLBACK_AVATAR) image.src = FALLBACK_AVATAR;
						}}
					/>
					<div class="recent-comments__body">
						<div class="recent-comments__meta">
							{#if item.nick}
								<span class="recent-comments__nick">{item.nick}</span>
							{/if}
							<span class="recent-comments__aside">
								{#if item.time}
									<time class="recent-comments__time" datetime={new Date(item.time).toISOString()}>
										{relativeTime(item.time)}
									</time>
									<span aria-hidden="true">·</span>
								{/if}
								<span class="recent-comments__source">{item.source}</span>
							</span>
						</div>
						<p class="recent-comments__text">{item.text}</p>
					</div>
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.recent-comments {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.recent-comments__item {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		min-width: 0;
		padding: 0.5rem;
		border-radius: var(--shape-corner-m);
		transition: background var(--m3e-duration-short) var(--m3e-easing-standard);
	}

	.recent-comments__item:hover {
		background: var(--btn-regular-bg-hover);
	}

	.recent-comments__avatar {
		flex-shrink: 0;
		width: 2rem;
		height: 2rem;
		border-radius: 9999px;
		object-fit: cover;
		box-shadow: inset 0 0 0 1px var(--outline-variant);
	}

	.recent-comments__body {
		min-width: 0;
		flex: 1;
	}

	.recent-comments__meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.75rem;
		line-height: 1rem;
	}

	.recent-comments__nick {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 500;
		color: var(--btn-content);
	}

	.recent-comments__aside {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.6875rem;
		white-space: nowrap;
		color: var(--on-surface-variant);
	}

	.recent-comments__text {
		margin: 0.25rem 0 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.75rem;
		line-height: 1.5;
		color: var(--on-surface-variant);
	}

	.recent-comments__hint {
		margin: 0;
		font-size: 0.8125rem;
		color: var(--on-surface-variant);
	}

	.recent-comments__skeleton {
		height: 3rem;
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


	/* 目标评论高亮：作用于 Waline 渲染出的卡片节点（跨组件，需 global） */
	:global(.recent-comments__target) {
		outline: 2px solid var(--primary);
		outline-offset: 4px;
		border-radius: var(--shape-corner-s);
		transition: outline-color var(--m3e-duration-medium)
			var(--m3e-easing-standard);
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

