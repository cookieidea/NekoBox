/**
 * 朋友圈同步脚本。
 *
 * 与 `steam:sync` / `anime:sync` 保持一致的用法：
 *   pnpm fcircle:sync              强制抓取全部友站
 *   pnpm fcircle:sync --if-stale   快照足够新时跳过
 *   pnpm fcircle:sync --dry-run    只打印计划，不联网
 *
 * 抓取结果写入 `src/data/friends-feed-snapshot.json`（已 gitignore，不进仓库）。
 * 单站失败会沿用上次快照并标记 stale，不会中断流程。
 */
import { existsSync, statSync } from "node:fs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getFriendsList } from "../../src/data/friends.ts";
import { getEnabledSubscriptions } from "../../src/data/subscriptions.ts";
import { loadFriendsFeed } from "../../src/utils/friends-feed.ts";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const SNAPSHOT_FILE = join(projectRoot, "src/data/friends-feed-snapshot.json");

/** `--if-stale` 的判定窗口：快照 24 小时内视为新鲜 */
const STALE_AFTER_HOURS = 24;

// 显式同步才允许写快照，与 Aemeath 的 FRIENDS_FEED_WRITE_SNAPSHOT 约定一致
process.env.FRIENDS_FEED_WRITE_SNAPSHOT = "1";

const args = new Set(process.argv.slice(2));
const ifStale = args.has("--if-stale");
const dryRun = args.has("--dry-run");

function log(message) {
	console.log(`[fcircle-sync] ${message}`);
}

function isSnapshotFresh() {
	if (!existsSync(SNAPSHOT_FILE)) return false;
	try {
		const ageHours = (Date.now() - statSync(SNAPSHOT_FILE).mtimeMs) / 3_600_000;
		return ageHours < STALE_AFTER_HOURS;
	} catch {
		return false;
	}
}

/** 快照里已收录的友站数，用于 dry-run 展示 */
function snapshotSourceCount() {
	try {
		const parsed = JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8"));
		return Array.isArray(parsed?.sources) ? parsed.sources.length : 0;
	} catch {
		return 0;
	}
}

async function main() {
	// 两个来源：友链里填了 rss 的 + 独立的单向订阅源
	const friends = getFriendsList()
		.filter((friend) => Boolean(friend.rss?.trim()))
		.map((friend) => ({ ...friend, sourceType: "friend" }));

	const subscriptions = getEnabledSubscriptions().map((item) => ({
		title: item.title,
		imgurl: item.imgurl ?? "",
		siteurl: item.siteurl ?? "",
		rss: item.feedUrl,
		sourceType: "subscription",
	}));

	const sources = [...friends, ...subscriptions];
	if (sources.length === 0) {
		log("友链和订阅源都为空，无需同步。");
		return;
	}

	if (ifStale && isSnapshotFresh()) {
		log(
			`快照未过期（< ${STALE_AFTER_HOURS} 小时），跳过。已收录 ${snapshotSourceCount()} 个友站。`,
		);
		return;
	}

	if (dryRun) {
		log(
			`dry-run：将抓取 ${sources.length} 个来源（${sources.map((f) => f.title).join("、")}）→ src/data/friends-feed-snapshot.json`,
		);
		return;
	}

	log(`正在抓取 ${sources.length} 个来源的 RSS/Atom…`);
	const feed = await loadFriendsFeed(sources, { cachedOnly: false });

	if (feed.sources.length === 0) {
		log(
			"没有抓到任何文章。常见原因：友站没有 RSS、首页也没有 <link rel=\"alternate\">，或站点不可达。",
		);
		log("页面会显示空状态，构建不受影响。");
		return;
	}

	log(
		`✓ ${feed.freshSources}/${feed.checkedCount} 个来源有更新，共 ${feed.items.length} 篇文章` +
			(feed.staleCount > 0 ? `（${feed.staleCount} 个未获取到数据）` : ""),
	);
	for (const source of feed.sources) {
		log(
			`  ${source.stale ? "◌" : "●"} ${source.friendTitle}  ${source.itemCount} 篇  ${source.feedUrl}`,
		);
	}
	log(`快照已写入 src/data/friends-feed-snapshot.json（本地文件，不入库）`);
}

main().catch((error) => {
	console.error(`[fcircle-sync] ✗ ${error?.message ?? error}`);
	console.error("[fcircle-sync] 已保留现有快照，构建流程可继续。");
	process.exitCode = 0;
});
