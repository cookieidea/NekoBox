/**
 * Steam 游戏库同步脚本。
 *
 * 与 `scripts/anime/sync.mjs` 同构：
 * - 显式执行（`pnpm steam:sync`），构建期与运行时都不联网；
 * - 凭据只从环境变量读取（变量名由 `steam.yml` 配置），绝不写入快照或日志；
 * - 拉取失败 / 无凭据 / 结果为空时保留已有快照，不让流水线中断。
 *
 * 用法：
 *   node scripts/steam/sync.mjs                 # 强制同步
 *   node scripts/steam/sync.mjs --if-stale      # 仅当快照过期时同步
 *   node scripts/steam/sync.mjs --dry-run       # 只打印将要做什么
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	resolveSteamOptions,
	steamConfig,
} from "../../src/config/steamConfig.ts";
import { loadEnvFile } from "../anime/load-env.mjs";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

// 加载 .env（本地开发用；线上走构建环境变量）
loadEnvFile();

const STEAM_API_BASE = "https://api.steampowered.com";
const STEAM_STORE_BASE = "https://store.steampowered.com";
const FETCH_TIMEOUT_MS = 15_000;

/** Steam API Key 是 32 位十六进制，绝不能出现在快照里 */
const SENSITIVE_PATTERNS = [/\b[0-9A-F]{32}\b/i, /\bapi[_-]?key\s*[:=]/i];

const args = new Set(process.argv.slice(2));
const ifStale = args.has("--if-stale");
const dryRun = args.has("--dry-run");
/** 只读快照、绝不联网：给部署环境兜底，避免连不上 Steam 时白等超时 */
const offline = args.has("--offline");

function log(message) {
	console.log(`[steam-sync] ${message}`);
}

function scanForSensitiveData(jsonString) {
	for (const pattern of SENSITIVE_PATTERNS) {
		if (pattern.test(jsonString)) {
			throw new Error(
				`Security Violation: forbidden sensitive pattern in snapshot data (${pattern})`,
			);
		}
	}
}

async function fetchJson(url, label) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		const response = await fetch(url, { signal: controller.signal });
		if (!response.ok) {
			throw new Error(`${label} → HTTP ${response.status}`);
		}
		return await response.json();
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Steam 的封面统一走官方 CDN，不自建、不下载，避免仓库膨胀。
 * `header.jpg` 几乎全量可用，尺寸 460×215，正好是横版卡片的比例。
 */
function steamCoverUrl(appId) {
	return `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/header.jpg`;
}

function toSnapshotGame(game, options) {
	const appId = Number(game.appid);
	const playtimeMinutes = Number(game.playtime_forever) || 0;
	return {
		appId,
		name: String(game.name ?? `App ${appId}`),
		hours: Math.round(playtimeMinutes / 60),
		lastPlayedAt:
			game.rtime_last_played > 0
				? new Date(game.rtime_last_played * 1000).toISOString()
				: null,
		cover: steamCoverUrl(appId),
		link: `https://store.steampowered.com/app/${appId}/`,
		platform: "PC",
		category: options.defaultCategory,
		status: options.defaultStatus,
	};
}

/**
 * 拉取单个游戏的商店详情（介绍、类型、分类、开发商、发布日期、官方封面）。
 *
 * 走 `store.steampowered.com/api/appdetails`，免 API Key，且在国内线路通常可达
 * （`api.steampowered.com` 往往不可达）。失败返回 null，由调用方回退到库接口的字段。
 */
async function fetchAppDetails(appId, language) {
	const url = `${STEAM_STORE_BASE}/api/appdetails?appids=${appId}&l=${encodeURIComponent(language)}`;
	try {
		const payload = await fetchJson(url, `appdetails ${appId}`);
		const entry = payload?.[String(appId)];
		if (!entry?.success || !entry.data) return null;
		const data = entry.data;
		const genres = Array.isArray(data.genres)
			? data.genres.map((g) => String(g?.description ?? "").trim()).filter(Boolean)
			: [];
		const categories = Array.isArray(data.categories)
			? data.categories
					.map((c) => String(c?.description ?? "").trim())
					.filter(Boolean)
			: [];
		return {
			description: String(data.short_description ?? "").trim(),
			developer: Array.isArray(data.developers)
				? data.developers.map(String).join(", ")
				: "",
			publisher: Array.isArray(data.publishers)
				? data.publishers.map(String).join(", ")
				: "",
			releaseDate: String(data.release_date?.date ?? "").trim(),
			cover: String(data.header_image ?? "").trim(),
			genres,
			categories,
			tags: [...new Set([...genres, ...categories.slice(0, 4)])].slice(0, 8),
		};
	} catch {
		return null;
	}
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 为排序后的前 N 款游戏补全商店详情。
 *
 * - 复用旧快照里已抓到的详情，重复同步时不重复请求；
 * - 单款失败只跳过该款，不影响整体；
 * - 相邻请求间按 `delayMs` 限速，避免触发商店接口的频率限制。
 */
async function enrichWithDetails(games, options, previousDetails) {
	const limit = options.details.maxGames > 0 ? options.details.maxGames : games.length;
	const targets = games.slice(0, limit);
	let fetched = 0;
	let reused = 0;
	let failed = 0;

	for (let index = 0; index < targets.length; index += 1) {
		const game = targets[index];
		const cached = previousDetails.get(game.appId);
		if (cached?.description) {
			Object.assign(game, cached);
			reused += 1;
			continue;
		}

		const detail = await fetchAppDetails(game.appId, options.details.language);
		if (detail) {
			Object.assign(game, detail);
			fetched += 1;
		} else {
			failed += 1;
		}

		if (index > 0 && index % 10 === 0) {
			log(`  详情进度 ${index}/${targets.length}…`);
		}

		// delayMs 为 0 时完全不等待（不排一次 setTimeout），全速串行请求
		if (options.details.delayMs > 0 && index < targets.length - 1) {
			await sleep(options.details.delayMs);
		}
	}

	log(
		`详情补全：新抓 ${fetched}，复用缓存 ${reused}，失败 ${failed}（上限 ${limit} 款）`,
	);
	return games;
}

function applyFilters(games, options) {
	const { sync } = options;
	const includeSet = new Set(sync.includeAppIds);
	const excludeSet = new Set(sync.excludeAppIds);
	const excludedNames = new Set(
		sync.excludeGames.map((name) => name.trim().toLowerCase()),
	);

	let filtered = games.filter((game) => {
		if (includeSet.size > 0) return includeSet.has(game.appId);
		if (excludeSet.has(game.appId)) return false;
		return !excludedNames.has(game.name.toLowerCase());
	});

	if (options.display.sortBy === "playtime") {
		filtered.sort((a, b) => b.hours - a.hours);
	} else if (options.display.sortBy === "lastPlayed") {
		filtered.sort((a, b) =>
			String(b.lastPlayedAt ?? "").localeCompare(String(a.lastPlayedAt ?? "")),
		);
	} else {
		filtered.sort((a, b) => a.name.localeCompare(b.name));
	}

	const limit = sync.maxGames > 0 ? sync.maxGames : 0;
	return limit > 0 ? filtered.slice(0, limit) : filtered;
}

function isSnapshotStaleByDays(filePath, days) {
	if (!existsSync(filePath)) return true;
	if (days <= 0) return true;
	try {
		const snapshot = JSON.parse(readFileSync(filePath, "utf8"));
		const generatedAt = Date.parse(snapshot.generatedAt ?? "");
		if (!Number.isFinite(generatedAt)) return true;
		const ageDays = (Date.now() - generatedAt) / 86_400_000;
		return ageDays >= days;
	} catch {
		return true;
	}
}

async function main() {
	const options = resolveSteamOptions(steamConfig);
	if (!options) {
		log("steamConfig.enable 为 false，跳过同步（页面也不会注入 Steam 数据）。");
		return;
	}

	const snapshotPath = join(projectRoot, options.snapshot.filePath);

	if (offline) {
		log(
			existsSync(snapshotPath)
				? `--offline：跳过联网，直接使用现有快照 ${options.snapshot.filePath}`
				: `--offline：没有快照 ${options.snapshot.filePath}，/games/ 不会显示 Steam 条目`,
		);
		return;
	}

	if (ifStale && !isSnapshotStaleByDays(snapshotPath, options.sync.staleAfterDays)) {
		log(
			`快照未过期（< ${options.sync.staleAfterDays} 天），跳过。目标：${options.snapshot.filePath}`,
		);
		return;
	}

	const steamId = (process.env[options.steamIdEnv] ?? "").trim();
	const apiKey = (process.env[options.apiKeyEnv] ?? "").trim();

	if (!steamId || !apiKey) {
		log(
			`缺少凭据（${options.steamIdEnv} / ${options.apiKeyEnv}），跳过在线同步并保留现有快照。`,
		);
		if (existsSync(snapshotPath)) {
			log(`保留旧快照：${options.snapshot.filePath}`);
		} else {
			log("尚无快照，/games/ 不会显示任何 Steam 条目。");
		}
		return;
	}

	if (dryRun) {
		log(
			`dry-run：将同步 ${options.snapshot.filePath}（排序 ${options.display.sortBy}，上限 ${options.sync.maxGames || "无"}）`,
		);
		return;
	}

	log(`正在拉取 Steam 库（steamId 尾号 ${steamId.slice(-4)}）…`);

	const summaryUrl = `${STEAM_API_BASE}/ISteamUser/GetPlayerSummaries/v2/?key=${apiKey}&steamids=${steamId}`;
	const ownedUrl = `${STEAM_API_BASE}/IPlayerService/GetOwnedGames/v1/?key=${apiKey}&steamid=${steamId}&include_appinfo=1&include_played_free_games=${options.sync.includeFreeGames ? 1 : 0}&include_extended_appinfo=0`;

	const [summary, owned] = await Promise.all([
		fetchJson(summaryUrl, "GetPlayerSummaries"),
		fetchJson(ownedUrl, "GetOwnedGames"),
	]);

	const player = summary?.response?.players?.[0] ?? null;
	const rawGames = owned?.response?.games ?? [];

	if (rawGames.length === 0) {
		log(
			"Steam 返回 0 款游戏。常见原因：个人资料未设为公开，或「游戏详情」未公开。保留旧快照。",
		);
		return;
	}

	const allGames = rawGames
		.map((game) => toSnapshotGame(game, options))
		.filter((game) => Number.isInteger(game.appId) && game.appId > 0);
	const games = applyFilters(allGames, options);

	// 复用上一次同步里已经抓到的商店详情，避免重复请求
	const previousDetails = new Map();
	if (existsSync(snapshotPath)) {
		try {
			const previous = JSON.parse(readFileSync(snapshotPath, "utf8"));
			for (const item of previous?.games ?? []) {
				if (item?.appId && item?.description) {
					previousDetails.set(Number(item.appId), item);
				}
			}
		} catch {
			// 旧快照损坏就当没有，继续全量补全
		}
	}

	if (options.details.enabled) {
		await enrichWithDetails(games, options, previousDetails);
	} else {
		log("details.enabled 为 false，跳过商店详情补全（无介绍与标签）。");
	}

	const snapshot = {
		generatedAt: new Date().toISOString(),
		player: player
			? {
					name: String(player.personaname ?? ""),
					avatar: String(player.avatarfull ?? ""),
					profileUrl: String(player.profileurl ?? ""),
				}
			: null,
		totalGames: allGames.length,
		games,
	};

	const json = JSON.stringify(snapshot, null, 2);
	scanForSensitiveData(json);

	await mkdir(dirname(snapshotPath), { recursive: true });
	await writeFile(snapshotPath, `${json}\n`, "utf8");

	log(
		`✓ 已同步 ${games.length} 款游戏（库内共 ${allGames.length}）→ ${options.snapshot.filePath}`,
	);
}

main().catch((error) => {
	console.error(`[steam-sync] ✗ ${error?.message ?? error}`);
	console.error(
		"[steam-sync] 已保留现有快照，构建流程可继续；如需排查可加 --dry-run。",
	);
	process.exitCode = 0;
});
