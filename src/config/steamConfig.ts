import type { ResolvedSteamOptions, SteamConfig } from "../types/steamConfig.ts";
import { withUserConfig } from "../utils/config-overlay.ts";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  Steam 游戏库同步配置
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * 遵循「零额外负担」原则与「配置管行为、数据管内容」的分层：
 * - 关闭（`enable: false`，默认）时不读快照、不向游戏页注入任何条目、零额外请求；
 * - 外部请求只发生在显式的 `pnpm steam:sync` 阶段，页面渲染与默认构建不联网；
 * - Steam API Key 仅通过环境变量注入同步进程，绝不进入客户端代码与 Git 提交。
 *
 * 同步结果是一份本地快照（默认 `src/data/steam-snapshots/steam.json`），
 * 与番剧同步同构：快照缺失、过期或同步失败时保留旧档，页面静默跳过。
 *
 * 【合并行为】
 * 开启后，Steam 条目会并入 `/games/` 页面，且**优先于手写条目**
 * （同一 appId / 同名游戏以 Steam 数据为准）。手写条目继续保留，
 * 只是不再覆盖 Steam 里已有的那些。
 */
export const steamConfig: SteamConfig = withUserConfig("steam", {
	/** 总开关：关闭时不读快照、不注入任何 Steam 条目 */
	enable: false,
	/** 存放 SteamID64 的环境变量名（值本身绝不写进仓库） */
	steamIdEnv: "STEAM_ID",
	/** 存放 Steam Web API Key 的环境变量名 */
	apiKeyEnv: "STEAM_API_KEY",

	sync: {
		/** 快照超过多少天视为过期，`--if-stale` 时会重新拉取 */
		staleAfterDays: 1,
		/** 是否包含免费游戏 */
		includeFreeGames: true,
		/** 最多同步多少款，0 表示不限 */
		maxGames: 0,
		/** 只同步这些 appId；非空时优先于排除项 */
		includeAppIds: [],
		/** 按 appId 排除 */
		excludeAppIds: [],
		/** 按游戏名排除（精确匹配，忽略大小写） */
		excludeGames: [],
	},

	/** 同步条目落到的分类 key，需存在于 games.yaml 的 categories 中 */
	defaultCategory: "steam",
	/** 同步条目的初始状态 */
	defaultStatus: "playing",

	statusRules: {
		/** 所有成就解锁即视为「已通关」 */
		completedByAchievements: true,
		/** 超过 30 天没玩归入 backlog；设为 0 关闭该规则 */
		backlogAfterDays: 30,
		/** 把愿望单里的游戏也拉进来，标记为 wishlist */
		includeWishlist: true,
	},

	display: {
		/** 是否展示游玩时长 */
		showHours: true,
		/** 排序：playtime | name | lastPlayed */
		sortBy: "playtime",
		/** 最多展示多少款，0 表示不限 */
		maxDisplay: 0,
	},

	details: {
		/** 抓取商店详情：介绍、类型标签、分类、开发商、发布日期、官方封面 */
		enabled: true,
		/** 补全多少款，0 表示全部；同步在 CI 里跑，不受部署时长影响 */
		maxGames: 0,
		/** 相邻请求间隔（毫秒）；0 表示不等待。商店接口有频率限制，被限流时调大 */
		delayMs: 0,
		/** 详情语言 */
		language: "schinese",
		/** 查询地区；国区独占游戏只在 cc=cn 下返回详情 */
		countryCode: "cn",
	},

	snapshot: {
		/** 快照目录（相对项目根） */
		directory: "src/data/steam-snapshots",
		/** 快照文件名 */
		file: "steam.json",
	},
});

const SAFE_FILENAME_PATTERN = /^[a-zA-Z0-9_-]+\.json$/;
const SAFE_DIRECTORY_PATTERN = /^[a-zA-Z0-9_\-/]+$/;
const STEAM_STATUSES = new Set([
	"playing",
	"completed",
	"backlog",
	"wishlist",
]);
const STEAM_SORT_MODES = new Set(["playtime", "name", "lastPlayed"]);

function positiveNumber(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0
		? value
		: fallback;
}

function numberArray(value: unknown): number[] {
	return Array.isArray(value)
		? value
				.map((item) => Number(item))
				.filter((item) => Number.isInteger(item) && item > 0)
		: [];
}

function stringArray(value: unknown): string[] {
	return Array.isArray(value)
		? value
				.map((item) => String(item).trim())
				.filter((item) => item.length > 0)
		: [];
}

/**
 * 校验并解析 Steam 配置，返回只读的标准选项。
 *
 * 目录与文件名做白名单校验，避免配置里写出目录穿越路径。
 */
export function resolveSteamOptions(
	config: SteamConfig,
): ResolvedSteamOptions | null {
	if (!config.enable) return null;

	const directory =
		typeof config.snapshot?.directory === "string" &&
		SAFE_DIRECTORY_PATTERN.test(config.snapshot.directory.trim())
			? config.snapshot.directory.trim().replace(/\/+$/, "")
			: "src/data/steam-snapshots";

	const file =
		typeof config.snapshot?.file === "string" &&
		SAFE_FILENAME_PATTERN.test(config.snapshot.file.trim())
			? config.snapshot.file.trim()
			: "steam.json";

	const sync = config.sync ?? {};
	const display = config.display ?? {};
	const details = config.details ?? {};
	const statusRules = config.statusRules ?? {};
	const rawStatus = String(config.defaultStatus ?? "playing");
	const rawSort = String(display.sortBy ?? "playtime");

	return {
		enable: true,
		steamIdEnv: String(config.steamIdEnv ?? "STEAM_ID").trim() || "STEAM_ID",
		apiKeyEnv:
			String(config.apiKeyEnv ?? "STEAM_API_KEY").trim() || "STEAM_API_KEY",
		snapshot: {
			directory,
			file,
			filePath: `${directory}/${file}`,
		},
		sync: {
			staleAfterDays: Math.max(
				0,
				positiveNumber(sync.staleAfterDays, 1),
			),
			includeFreeGames: sync.includeFreeGames !== false,
			maxGames: Math.floor(positiveNumber(sync.maxGames, 0)),
			includeAppIds: numberArray(sync.includeAppIds),
			excludeAppIds: numberArray(sync.excludeAppIds),
			excludeGames: stringArray(sync.excludeGames),
		},
		defaultCategory:
			String(config.defaultCategory ?? "steam").trim() || "steam",
		defaultStatus: (STEAM_STATUSES.has(rawStatus)
			? rawStatus
			: "playing") as ResolvedSteamOptions["defaultStatus"],
		display: {
			showHours: display.showHours !== false,
			sortBy: (STEAM_SORT_MODES.has(rawSort)
				? rawSort
				: "playtime") as ResolvedSteamOptions["display"]["sortBy"],
			maxDisplay: Math.floor(positiveNumber(display.maxDisplay, 0)),
		},
		statusRules: {
			completedByAchievements: statusRules.completedByAchievements !== false,
			backlogAfterDays: Math.floor(
				positiveNumber(statusRules.backlogAfterDays, 30),
			),
			includeWishlist: statusRules.includeWishlist !== false,
		},
		details: {
			enabled: details.enabled !== false,
			maxGames: Math.floor(positiveNumber(details.maxGames, 0)),
			delayMs: Math.floor(positiveNumber(details.delayMs, 0)),
			language:
				String(details.language ?? "schinese").trim() || "schinese",
			countryCode:
				String(details.countryCode ?? "cn").trim().toLowerCase() || "cn",
		},
	};
}

export type { ResolvedSteamOptions, SteamConfig };
