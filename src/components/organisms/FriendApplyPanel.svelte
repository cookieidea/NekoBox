<script lang="ts">
import Icon from "@components/atoms/display/Icon.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

interface Props {
	/** 本站信息，供申请者复制 */
	siteName: string;
	siteDesc: string;
	siteUrl: string;
	avatar: string;
	rss: string;
	screenshot: string;
	/** 申请入口 */
	email: string;
	issueUrl: string;
	/** 友链规则 */
	notes: readonly string[];
}

let {
	siteName,
	siteDesc,
	siteUrl,
	avatar,
	rss,
	screenshot,
	email,
	issueUrl,
	notes,
}: Props = $props();

/** 复制成功后高亮哪一行（用字段 key 标识） */
let copiedKey = $state("");
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

async function copy(key: string, value: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(value);
	} catch {
		// 剪贴板不可用（非安全上下文等）时不打断交互
		return;
	}
	copiedKey = key;
	if (copiedTimer) clearTimeout(copiedTimer);
	copiedTimer = setTimeout(() => {
		copiedKey = "";
		copiedTimer = null;
	}, 1500);
}

$effect(() => {
	return () => {
		if (copiedTimer) clearTimeout(copiedTimer);
	};
});

const fields = $derived(
	[
		{
			key: "title",
			label: i18n(I18nKey.friendsApplyFieldTitle),
			value: siteName,
		},
		{
			key: "desc",
			label: i18n(I18nKey.friendsApplyFieldDesc),
			value: siteDesc,
		},
		{ key: "url", label: i18n(I18nKey.friendsApplyFieldUrl), value: siteUrl },
		{
			key: "avatar",
			label: i18n(I18nKey.friendsApplyFieldAvatar),
			value: avatar,
		},
		{ key: "rss", label: i18n(I18nKey.friendsApplyFieldRss), value: rss },
		...(screenshot
			? [
					{
						key: "shot",
						label: i18n(I18nKey.friendsApplyFieldShot),
						value: screenshot,
					},
				]
			: []),
	].filter((field) => field.value),
);

const applyTemplate = $derived(
	[
		`${i18n(I18nKey.friendsApplyFieldTitle)}: `,
		`${i18n(I18nKey.friendsApplyFieldDesc)}: `,
		`${i18n(I18nKey.friendsApplyFieldUrl)}: `,
		`${i18n(I18nKey.friendsApplyFieldAvatar)}: `,
		`${i18n(I18nKey.friendsApplyFieldRss)}: `,
	].join("\n"),
);
</script>

<div class="friend-apply">
	<!-- 复制结果的无障碍播报：视觉上只有图标变化，读屏需要文字反馈 -->
	<span class="sr-only" aria-live="polite"
		>{copiedKey ? i18n(I18nKey.friendsApplyCopied) : ""}</span
	>
	<header class="friend-apply__header">
		<span class="friend-apply__header-icon">
			<Icon icon="material-symbols:handshake-outline-rounded" aria-hidden="true" />
		</span>
		<h2 class="friend-apply__header-title">{i18n(I18nKey.friendsApply)}</h2>
	</header>

	<div class="friend-apply__grid">
		<section class="friend-apply__panel" aria-labelledby="friend-apply-site">
			<div class="friend-apply__owner">
				<span class="friend-apply__avatar">
					{#if avatar}
						<img src={avatar} alt={siteName} width="64" height="64" loading="lazy" />
					{:else}
						<span class="friend-apply__avatar-fallback" aria-hidden="true">{siteName.slice(0, 1)}</span>
					{/if}
				</span>
				<span class="friend-apply__owner-text">
					<span class="friend-apply__owner-name">{siteName}</span>
					<span class="friend-apply__owner-desc">{siteDesc}</span>
				</span>
			</div>

			<h3 id="friend-apply-site" class="friend-apply__section-title">
				{i18n(I18nKey.friendsApplyMySite)}
			</h3>

			<ul class="friend-apply__fields">
				{#each fields as field (field.key)}
					<li class="friend-apply__field">
						<span class="friend-apply__field-label">{field.label}</span>
						<span class="friend-apply__field-value">{field.value}</span>
						<button
							type="button"
							class="friend-apply__copy"
							aria-label={`${i18n(I18nKey.friendsApplyCopy)}: ${field.label}`}
							onclick={() => copy(field.key, field.value)}
						>
							{#if copiedKey === field.key}
								<Icon icon="material-symbols:check-rounded" aria-hidden="true" />
							{:else}
								<Icon icon="material-symbols:content-copy-rounded" aria-hidden="true" />
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		</section>

		<section class="friend-apply__panel" aria-labelledby="friend-apply-steps">
			<h3 id="friend-apply-steps" class="friend-apply__section-title">
				{i18n(I18nKey.friendsApply)}
			</h3>

			<ol class="friend-apply__steps">
				<li class="friend-apply__step">
					<span class="friend-apply__step-index" aria-hidden="true">1</span>
					<div class="friend-apply__step-body">
						<p class="friend-apply__step-title">{i18n(I18nKey.friendsApplyStep1)}</p>
						<p class="friend-apply__step-desc">{i18n(I18nKey.friendsApplyStep1Desc)}</p>
					</div>
				</li>

				<li class="friend-apply__step">
					<span class="friend-apply__step-index" aria-hidden="true">2</span>
					<div class="friend-apply__step-body">
						<p class="friend-apply__step-title">{i18n(I18nKey.friendsApplyStep2)}</p>
						<p class="friend-apply__step-desc">{i18n(I18nKey.friendsApplyStep2Desc)}</p>

						{#if issueUrl}
							<a class="friend-apply__issue" href={issueUrl} target="_blank" rel="noopener noreferrer">
								<span class="friend-apply__issue-icon">
									<Icon icon="fa7-brands:github" aria-hidden="true" />
								</span>
								<span class="friend-apply__issue-text">
									<span class="friend-apply__issue-title">{i18n(I18nKey.friendsApplyIssue)}</span>
									<span class="friend-apply__issue-desc">{i18n(I18nKey.friendsApplyIssueDesc)}</span>
								</span>
								<Icon icon="material-symbols:chevron-right-rounded" aria-hidden="true" />
							</a>
						{/if}

						{#if email}
							<p class="friend-apply__or">{i18n(I18nKey.friendsApplyOr)}</p>
							<p class="friend-apply__email">
								<Icon icon="material-symbols:mail-outline-rounded" aria-hidden="true" />
								<a href={`mailto:${email}`}>{email}</a>
							</p>
						{/if}

						<div class="friend-apply__template">
							<span class="friend-apply__template-head">
								<span>{i18n(I18nKey.friendsApplyTemplate)}</span>
								<button
									type="button"
									class="friend-apply__copy friend-apply__copy-inline"
									aria-label={i18n(I18nKey.friendsApplyCopy)}
									onclick={() => copy("template", applyTemplate)}
								>
									{#if copiedKey === "template"}
										<Icon icon="material-symbols:check-rounded" aria-hidden="true" />
									{:else}
										<Icon icon="material-symbols:content-copy-rounded" aria-hidden="true" />
									{/if}
								</button>
							</span>
							<pre class="friend-apply__template-body">{applyTemplate}</pre>
						</div>
					</div>
				</li>

				<li class="friend-apply__step">
					<span class="friend-apply__step-index" aria-hidden="true">3</span>
					<div class="friend-apply__step-body">
						<p class="friend-apply__step-title">{i18n(I18nKey.friendsApplyStep3)}</p>
						<p class="friend-apply__step-desc">{i18n(I18nKey.friendsApplyStep3Desc)}</p>
					</div>
				</li>
			</ol>
		</section>
	</div>

	{#if notes.length > 0}
		<section class="friend-apply__rules">
			<h3 class="friend-apply__section-title">{i18n(I18nKey.friendsApplyRules)}</h3>
			<ul>
				{#each notes as note}
					<li><span class="friend-apply__dot" aria-hidden="true"></span>{note}</li>
				{/each}
			</ul>
		</section>
	{/if}
	</div>

<style>
	.friend-apply {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		margin-top: 1rem;
		padding: 1.5rem;
		overflow: visible;
		border: 1px solid var(--line-divider);
		border-radius: var(--shape-corner-l);
		background: var(--card-bg);
	}

	.friend-apply__header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.friend-apply__header-icon {
		display: inline-flex;
		flex-shrink: 0;
		width: 1.375rem;
		height: 1.375rem;
		color: var(--primary);
		border-radius: var(--shape-corner-s);
		object-fit: cover;
	}

	.friend-apply__header-icon :global(svg) {
		width: 1.25rem;
		height: 1.25rem;
	}

	.friend-apply__header-title {
		margin: 0;
		font-size: var(--m3e-type-title-medium);
		font-weight: 700;
	}

	.friend-apply__grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
		gap: 1rem;
		align-items: start;
	}

	.friend-apply__panel {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1.25rem;
		border: 1px solid var(--line-divider);
		border-radius: var(--shape-corner-l);
	}

	.friend-apply__owner {
		display: flex;
		align-items: center;
		gap: 0.875rem;
	}

	.friend-apply__avatar-fallback {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 4rem;
		height: 4rem;
		border-radius: var(--shape-corner-m);
		background: var(--btn-regular-bg);
		color: var(--primary);
		font-size: 1.5rem;
		font-weight: 700;
	}

	.friend-apply__avatar {
		position: relative;
		display: inline-flex;
		flex-shrink: 0;
		width: 4rem;
		height: 4rem;
		overflow: hidden;
		border-radius: var(--shape-corner-m);
		outline: 2px solid color-mix(in oklch, var(--primary) 20%, transparent);
		outline-offset: 2px;
	}

	.friend-apply__avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}



	.friend-apply__owner-text {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		min-width: 0;
	}

	.friend-apply__owner-name {
		font-size: var(--m3e-type-title-small);
		font-weight: 700;
	}

	.friend-apply__owner-desc {
		font-size: var(--m3e-type-body-small);
		color: var(--content-muted);
	}

	.friend-apply__section-title {
		margin: 0;
		font-size: var(--m3e-type-title-small);
		font-weight: 700;
	}

	.friend-apply__fields {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.friend-apply__field {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.625rem;
		border-radius: var(--shape-corner-m);
		background: color-mix(in oklch, var(--card-bg) 60%, var(--line-divider) 40%);
	}

	.friend-apply__field-label {
		flex-shrink: 0;
		width: 5.5rem;
		font-size: var(--m3e-type-label-small);
		color: var(--content-muted);
	}

	.friend-apply__field-value {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		font-size: var(--m3e-type-body-small);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.friend-apply__copy {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		padding: 0;
		border: none;
		border-radius: var(--shape-corner-s);
		background: var(--btn-regular-bg);
		color: var(--btn-content);
		cursor: pointer;
		transition: opacity var(--m3e-duration-short) var(--m3e-easing-standard);
	}

	.friend-apply__copy :global(svg) {
		width: 0.875rem;
		height: 0.875rem;
	}

	.friend-apply__copy:hover {
		opacity: 0.8;
	}

	.friend-apply__copy-inline {
		width: 1.5rem;
		height: 1.5rem;
	}

	.friend-apply__steps {
		display: flex;
		flex-direction: column;
		gap: 0.875rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.friend-apply__step {
		display: flex;
		align-items: flex-start;
		gap: 0.625rem;
	}

	.friend-apply__step-index {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: 9999px;
		background: var(--primary);
		color: var(--on-primary);
		font-size: var(--m3e-type-label-small);
		font-weight: 700;
	}

	.friend-apply__step-body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
	}

	.friend-apply__step-title {
		margin: 0;
		font-size: var(--m3e-type-body-medium);
		font-weight: 600;
	}

	.friend-apply__step-desc {
		margin: 0;
		font-size: var(--m3e-type-body-small);
		color: var(--content-muted);
		line-height: 1.5;
	}

	.friend-apply__issue {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		margin-top: 0.25rem;
		padding: 0.625rem 0.75rem;
		border: 1px solid var(--line-divider);
		border-radius: var(--shape-corner-m);
		color: inherit;
		text-decoration: none;
		transition: border-color var(--m3e-duration-short) var(--m3e-easing-standard);
	}

	.friend-apply__issue:hover {
		border-color: var(--primary);
	}

	.friend-apply__issue-icon {
		display: inline-flex;
		flex-shrink: 0;
	}

	.friend-apply__issue-icon :global(svg) {
		width: 1.125rem;
		height: 1.125rem;
	}

	.friend-apply__issue-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.friend-apply__issue-title {
		font-size: var(--m3e-type-body-small);
		font-weight: 600;
	}

	.friend-apply__issue-desc {
		font-size: var(--m3e-type-label-small);
		color: var(--content-muted);
	}

	.friend-apply__or {
		margin: 0.25rem 0 0;
		font-size: var(--m3e-type-label-small);
		color: var(--content-muted);
	}

	.friend-apply__email {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		margin: 0;
		font-size: var(--m3e-type-body-small);
	}

	.friend-apply__email a {
		color: var(--primary);
		text-decoration: none;
	}

	.friend-apply__template {
		margin-top: 0.25rem;
		border: 1px solid var(--line-divider);
		border-radius: var(--shape-corner-m);
		overflow: hidden;
	}

	.friend-apply__template-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.375rem 0.625rem;
		font-size: var(--m3e-type-label-small);
		color: var(--content-muted);
		background: color-mix(in oklch, var(--card-bg) 70%, var(--line-divider) 30%);
	}

	.friend-apply__template-body {
		margin: 0;
		padding: 0.625rem;
		font-family: var(--font-mono, monospace);
		font-size: var(--m3e-type-label-small);
		line-height: 1.7;
		white-space: pre-wrap;
		word-break: break-word;
	}

	.friend-apply__rules {
		padding: 1rem 1.25rem;
		border: 1px solid var(--line-divider);
		border-radius: var(--shape-corner-l);
	}

	.friend-apply__rules ul {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 0.5rem 0 0;
		padding: 0;
		list-style: none;
	}

	.friend-apply__rules li {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		font-size: var(--m3e-type-body-small);
		line-height: 1.6;
		color: var(--content-muted);
	}

	.friend-apply__dot {
		flex-shrink: 0;
		width: 0.375rem;
		height: 0.375rem;
		margin-top: 0.55rem;
		border-radius: 9999px;
		background: var(--primary);
	}
</style>
