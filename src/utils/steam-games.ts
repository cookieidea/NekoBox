import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GameItem } from "@/types/gamesConfig";
import type { ResolvedSteamOptions } from "@/types/steamConfig";

/**
 * 读取 Steam 同步快照并转成游戏页可用的条目。
 *
 * 设计约束：
 * - 快照缺失、损坏、结构不符时一律返回空数组，绝不抛错中断构建；
 * - 只有 `enable: true` 且 `resolveSteamOptions()` 返回非 null 时才可能读文件，
 *   关闭状态下零文件 IO、零额外负担；
 * - 封面直接用 Steam 官方 CDN 直链，不下载、不进仓库。
 */

type SnapshotGame = {
	appId?: number;
	name?: string;
	hours?: number;
	lastPlayedAt?: string | null;
	cover?: string;
	link?: string;
	platform?: string;
	category?: string;
	status?: string;
	/** 以下为商店详情，`details.enabled` 抓到的才有 */
	description?: string;
	developer?: string;
	publisher?: string;
	releaseDate?: string;
	tags?: string[];
};

type SteamSnapshot = {
	generatedAt?: string;
	totalGames?: number;
	games?: SnapshotGame[];
};

function snapshotPath(options: ResolvedSteamOptions): string {
	return join(process.cwd(), options.snapshot.filePath);
}

export function readSteamSnapshot(
	options: ResolvedSteamOptions | null,
): SteamSnapshot | null {
	if (!options) return null;
	const file = snapshotPath(options);
	if (!existsSync(file)) return null;
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as SteamSnapshot;
		return Array.isArray(parsed?.games) ? parsed : null;
	} catch {
		return null;
	}
}

function toGameItem(
	game: SnapshotGame,
	options: ResolvedSteamOptions,
): GameItem | null {
	const appId = Number(game.appId);
	if (!Number.isInteger(appId) || appId <= 0) return null;
	const name = String(game.name ?? "").trim();
	if (!name) return null;

	const hours =
		typeof game.hours === "number" && Number.isFinite(game.hours)
			? Math.max(0, Math.round(game.hours))
			: undefined;

	const developer = String(game.developer ?? "").trim();
	const description = String(game.description ?? "").trim();
	const tags = Array.isArray(game.tags)
		? game.tags.map((tag) => String(tag).trim()).filter(Boolean)
		: [];
	// 发布年份从商店详情里取（形如「2011 年 5 月 16 日」或「2011 年 5 月 16 日」），
	// 取不到就留空，避免在卡片上显示错误的年份。
	const yearMatch = String(game.releaseDate ?? "").match(/(\d{4})/);

	return {
		id: `steam-${appId}`,
		name,
		developer: developer || "Steam",
		category: String(game.category ?? options.defaultCategory),
		status: (game.status ??
			options.defaultStatus) as GameItem["status"],
		cover: game.cover || undefined,
		icon: game.cover ? undefined : "fa7-brands:steam",
		hours: options.display.showHours ? hours : undefined,
		platform: String(game.platform ?? "PC"),
		year: yearMatch?.[1],
		tags,
		description,
		link: String(game.link ?? `https://store.steampowered.com/app/${appId}/`),
	};
}

/**
 * 读取 Steam 条目并应用展示层排序与截断。
 *
 * 排序在这里做而不是同步时做，是为了让 `display.sortBy` 改动后无需重新同步。
 */
export function loadSteamGames(
	options: ResolvedSteamOptions | null,
): GameItem[] {
	const snapshot = readSteamSnapshot(options);
	if (!options || !snapshot?.games) return [];

	const items = snapshot.games
		.map((game) => toGameItem(game, options))
		.filter((item): item is GameItem => item !== null);

	const sorted = [...items].sort((a, b) => {
		if (options.display.sortBy === "name") {
			return a.name.localeCompare(b.name);
		}
		if (options.display.sortBy === "playtime") {
			return (b.hours ?? 0) - (a.hours ?? 0);
		}
		return a.name.localeCompare(b.name);
	});

	const limit = options.display.maxDisplay;
	return limit > 0 ? sorted.slice(0, limit) : sorted;
}

function normalizeName(name: string): string {
	return name.trim().toLowerCase();
}

/**
 * 合并手写条目与 Steam 条目，**Steam 优先**。
 *
 * 判重依据是游戏名（忽略大小写）：手写条目若与某个 Steam 条目同名，
 * 以 Steam 数据为准；不同名的手写条目原样保留。
 *
 * 之所以用名字而不是 id：手写条目用的是自定义 id（如 `minecraft`），
 * Steam 条目是 `steam-<appid>`，两者天然对不上，而名字是唯一稳定的公共键。
 */
export function mergeSteamFirst(
	manual: readonly GameItem[],
	steam: readonly GameItem[],
): GameItem[] {
	if (steam.length === 0) return [...manual];
	const steamNames = new Set(steam.map((item) => normalizeName(item.name)));
	const keptManual = manual.filter(
		(item) => !steamNames.has(normalizeName(item.name)),
	);
	return [...keptManual, ...steam];
}
