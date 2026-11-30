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
const FETCH_TIMEOUT_MS = 15_000;

/** Steam API Key 是 32 位十六进制，绝不能出现在快照里 */
const SENSITIVE_PATTERNS = [/\b[0-9A-F]{32}\b/i, /\bapi[_-]?key\s*[:=]/i];

const args = new Set(process.argv.slice(2));
const ifStale = args.has("--if-stale");
const dryRun = args.has("--dry-run");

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
