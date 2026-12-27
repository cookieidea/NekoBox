<script lang="ts">
/**
 * 游戏展示主体（有机体）：实时搜索 + 分类筛选（带 LoadingIndicator 过渡）
 * + 横屏卡片网格。
 * - 筛选状态与搜索词/页码同步 URL（?category= / ?q= / ?page=），刷新/分享/回退保留；
 * - 网格采用拉伸对齐（landscape 卡片同高等宽成行，页脚按钮对齐），
 *   与设备页的瀑布流打包刻意区分；
 * - 卡片为横屏封面主视觉的 GameCard。
 */
import Card from "@components/atoms/display/Card.svelte";
import Icon from "@components/atoms/display/Icon.svelte";
import LoadingIndicator from "@components/atoms/feedback/LoadingIndicator.svelte";
import CollectionFilters from "@components/molecules/CollectionFilters.svelte";
import GameCard from "@components/molecules/GameCard.svelte";
import ListPagination from "@components/molecules/ListPagination.svelte";
import PageHeader from "@components/molecules/PageHeader.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { createListHistory } from "@utils/list-history";
import { normalizePage, normalizePageSize } from "@utils/pagination";
import { onMount } from "svelte";
import type { GameCategory, GameItem } from "@/types/gamesConfig";

let {
	categories = [] as GameCategory[],
	items = [] as GameItem[],
	title = i18n(I18nKey.games),
	subtitle = i18n(I18nKey.gamesBanner),
	pageSize = 24,
}: {
	categories?: GameCategory[];
	items?: GameItem[];
	title?: string;
	subtitle?: string;
	/** 每页数量，来自 games.yaml */
	pageSize?: number;
} = $props();

let query = $state("");
let selectedCategory = $state("");
let page = $state(1);
let toolsEl = $state<HTMLElement | null>(null);

/** 筛选过渡三段态：loading 展示指示器 → out 指示器淡出 → idle 列表 stagger 揭幕 */
type FilterPhase = "idle" | "loading" | "out";
let phase = $state<FilterPhase>("idle");
let phaseTimers: ReturnType<typeof setTimeout>[] = [];

const enabledItems = $derived(items.filter((item) => item.enable !== false));
const activeCategories = $derived(
	categories.filter((category) =>
		enabledItems.some((item) => item.category === category.key),
	),
);

const categoryChipItems = $derived(
	activeCategories.map((category) => ({
		value: category.key,
		label: category.label,
		leadingIcon: category.icon ?? "",
	})),
);

const filteredItems = $derived.by(() => {
	const normalized = query.trim().toLowerCase();
	return enabledItems.filter((item) => {
		if (selectedCategory && item.category !== selectedCategory) return false;
		if (!normalized) return true;
		return [
			item.name,
			item.developer,
			item.platform ?? "",
			item.year ?? "",
			item.description,
			...(item.tags ?? []),
		].some((val) => val.toLowerCase().includes(normalized));
	});
});

// 分页：与番剧页同一套（utils/pagination + ListPagination + 列表历史）
const size = $derived(normalizePageSize(pageSize));
const totalPages = $derived(Math.ceil(filteredItems.length / size));
const currentPage = $derived(normalizePage(page, totalPages));
const visibleItems = $derived(
	filteredItems.slice((currentPage - 1) * size, currentPage * size),
);

const listHistory = createListHistory({
	read: (params) => {
		query = params.get("q") || "";
		selectedCategory = params.get("category") || "";
		page = normalizePage(params.get("page"), totalPages);
	},
	write: (params) => {
		for (const key of ["q", "category", "page"]) params.delete(key);
		if (query.trim()) params.set("q", query.trim());
		if (selectedCategory) params.set("category", selectedCategory);
		if (currentPage > 1) params.set("page", String(currentPage));
	},
	element: () => toolsEl,
});

function setQuery(value: string) {
	query = value;
	page = 1;
	listHistory.replace();
}

/** 切换分页：写入列表历史并滚回列表顶部 */
function changePage(value: number) {
	const next = normalizePage(value, totalPages);
	if (next === currentPage) return;
	page = next;
	listHistory.push();
	listHistory.scroll();
}

/** 任一筛选变化：指示器展示 → 淡出 → 网格 stagger 揭幕 */
function onFilterChange() {
	page = 1;
	listHistory.replace();
	phaseTimers.forEach(clearTimeout);
	phase = "loading";
	phaseTimers = [
		setTimeout(() => {
			phase = "out";
		}, 300),
		setTimeout(() => {
			phase = "idle";
		}, 300 + 150),
	];
}

onMount(() => {
	const disconnect = listHistory.connect();
	listHistory.replace();
	return () => {
		disconnect();
		phaseTimers.forEach(clearTimeout);
	};
});
</script>

<Card color="var(--card-bg)" radius="l" class="games-section px-3 py-4 sm:px-8 sm:py-6">
	<PageHeader
		icon="material-symbols:sports-esports-outline-rounded"
		{title}
		{subtitle}
	/>

	{#if enabledItems.length > 0}
		<div class="games-section__tools" bind:this={toolsEl} tabindex="-1">
			<CollectionFilters
				bind:query={() => query, setQuery}
				bind:category={selectedCategory}
				items={categoryChipItems}
				label={i18n(I18nKey.gamesCategoryLabel)}
				count={filteredItems.length ? `${filteredItems.length} ${i18n(I18nKey.gamesCounts)}` : ""}
				onchange={onFilterChange}
			/>
		</div>
	{/if}

	{#if phase !== "idle"}
		<!-- 筛选过渡：contained 指示器展示后淡出，再由网格 stagger 揭幕 -->
		<div
			class="games-section__loading"
			class:games-section__loading--out={phase === "out"}
		>
			<LoadingIndicator contained size={64} />
		</div>
	{:else if filteredItems.length > 0}
		{#key `${selectedCategory}|${query}|${currentPage}`}
			<div class="games-section__grid" id="games-grid" aria-live="polite">
				{#each visibleItems as game, index (game.id)}
					<GameCard {game} delay={Math.min(index, 7) * 45} />
				{/each}
			</div>
		{/key}
		{#if totalPages > 1}
			<div class="games-section__pagination">
				<ListPagination {currentPage} {totalPages} onpagechange={changePage} />
			</div>
		{/if}
	{:else}
		<div class="games-section__empty">
			<Icon icon="material-symbols:sports-esports-outline-rounded" aria-hidden="true" />
			<span>{i18n(I18nKey.gamesNoResults)}</span>
		</div>
	{/if}
</Card>

<style lang="stylus">
@import "../../styles/breakpoints.styl"

.games-section
	&__loading
		display: flex
		align-items: center
		justify-content: center
		min-height: 11rem
		padding-top: 1.5rem

		&--out
			animation: games-loading-out var(--m3e-duration-short) var(--m3e-easing-emphasized-accelerate) both

	&__pagination
		margin-top: var(--m3e-space-6)
		min-height: 3rem

	&__empty
		display: flex
		flex-direction: column
		align-items: center
		justify-content: center
		gap: 0.875rem
		min-height: 12rem
		padding-top: 1.5rem
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-large)

		> :global(svg)
			width: 2.75rem
			height: 2.75rem
			color: var(--outline)

	/* 横屏卡片网格：单列移动端起步，≥md 两列以上等高成行 */
	&__grid
		display: grid
		grid-template-columns: minmax(0, 1fr)
		gap: var(--m3e-space-4)
		margin-top: var(--m3e-space-5)
		align-items: stretch

		@media (min-width: bp-md)
			grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr))

/* 指示器退场：淡出 + 轻微收拢（reduced-motion 由全局规则压至终态） */
@keyframes games-loading-out
	from
		opacity: 1
		transform: none
	to
		opacity: 0
		transform: scale(0.96)
</style>
