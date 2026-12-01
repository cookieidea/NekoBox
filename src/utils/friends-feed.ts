import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import sanitizeHtml from "sanitize-html";

/**
 * 朋友圈：聚合友链站点的最新文章。
 *
 * 设计要点（对齐 Aemeath 的实现）：
 * - 快照只留在本地（`.gitignore` 已排除），不进仓库；
 * - 构建/开发时抓取，失败则沿用上次快照并标 `stale`，绝不中断构建；
 * - 单站先按快照里记录的 feed 地址抓，失败才去探测常见路径；
 * - 抓取结果写回快照，下次构建更快、友站临时挂掉也有内容。
 */

const FETCH_TIMEOUT_MS = 8000;
const FETCH_RETRY_ATTEMPTS = 3;
const FETCH_RETRY_DELAY_MS = 350;
const MAX_FEED_LENGTH = 1_500_000;
const MAX_ITEMS_PER_FRIEND = 6;
const FETCH_CONCURRENCY = 5;
const MEMORY_TTL_MS = 5 * 60_000;

/** 常见 Feed 路径；友链未显式配置 rss 时依次探测 */
const DEFAULT_FEED_PATHS = [
	"rss.xml",
	"feed.xml",
	"feed/",
	"atom.xml",
	"index.xml",
	"?feed=rss2",
];

/** 快照位置：与 steam 快照一样只存在于本地 */
const SNAPSHOT_FILE = join(
	process.cwd(),
	"src/data/friends-feed-snapshot.json",
);

/**
 * 朋友圈只需要友链的这几个字段。
 *
 * 刻意用本地最小类型而不直接依赖 `@/data/friends`：那个文件由内容仓同步覆盖，
 * 类型里未必声明 `rss`，耦合过去会连带报错。
 */
export type FeedFriend = {
	title: string;
	imgurl: string;
	siteurl: string;
	/** 可选：该站的 RSS/Atom 地址；留空则自动探测常见路径 */
	rss?: string;
	/**
	 * 来源类型，仅用于展示区分：
	 * - `friend`：友链（双向互换）
	 * - `subscription`：单向订阅源（只进朋友圈）
	 *
	 * 缺省按 `friend` 处理，保证既有调用方不用改。
	 */
	sourceType?: "friend" | "subscription";
};

export type FriendFeedItem = {
	friendTitle: string;
	friendUrl: string;
	avatar: string;
	title: string;
	link: string;
	description: string;
	publishedAt: Date | null;
};

export type FriendFeedSource = {
	friendTitle: string;
	friendUrl: string;
	feedUrl: string;
	itemCount: number;
	/** true 表示本次抓取失败，用的是上次快照里的旧数据 */
	stale: boolean;
};

export type FriendsFeed = {
	items: FriendFeedItem[];
	sources: FriendFeedSource[];
	/** 配置里启用的友站总数 */
	checkedCount: number;
	/** 本次成功拿到新数据的友站数 */
	freshSources: number;
	/** 抓取失败（用了旧快照或完全没有数据）的友站数 */
	staleCount: number;
};

type ParsedFeedItem = {
	title: string;
	link: string;
	description: string;
	publishedAt: Date | null;
};

type FeedRecord = {
	friend: FeedFriend;
	feedUrl: string;
	items: ParsedFeedItem[];
	stale: boolean;
};

type SnapshotSource = {
	friendUrl: string;
	feedUrl: string;
	items: Array<{
		title: string;
		link: string;
		description: string;
		publishedAt: string | null;
	}>;
};

type Snapshot = {
	version: 1;
	sources: SnapshotSource[];
};

/* ── XML / HTML 清洗 ─────────────────────────────────────── */

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	nbsp: " ",
	quot: '"',
};

function decodeXmlEntities(value: string): string {
	return value.replace(
		/&(#x[\da-f]+|#\d+|[a-z][\da-z]+);/gi,
		(_, entity: string) => {
			const normalized = entity.toLowerCase();
			if (normalized.startsWith("#x")) {
				return String.fromCodePoint(Number.parseInt(normalized.slice(2), 16));
			}
			if (normalized.startsWith("#")) {
				return String.fromCodePoint(Number.parseInt(normalized.slice(1), 10));
			}
			return NAMED_ENTITIES[normalized] ?? `&${entity};`;
		},
	);
}

/** 去掉 CDATA、脚本、样式与全部标签，得到纯文本摘要 */
function cleanText(value: string): string {
	const withoutCdata = value
		.replace(/^\s*<!\[CDATA\[/i, "")
		.replace(/\]\]>\s*$/i, "")
		.replace(/<script[\s\S]*?<\/script>/gi, "")
		.replace(/<style[\s\S]*?<\/style>/gi, "");
	const sanitized = sanitizeHtml(withoutCdata, {
		allowedTags: [],
		allowedAttributes: {},
	});
	return decodeXmlEntities(sanitized).replace(/\s+/g, " ").trim();
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractTag(block: string, names: string[]): string {
	for (const name of names) {
		const match = block.match(
			new RegExp(
				`<${escapeRegExp(name)}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapeRegExp(name)}>`,
				"i",
			),
		);
		if (match?.[1]) return match[1];
	}
	return "";
}

function extractAttribute(tag: string, name: string): string {
	const match = tag.match(
		new RegExp(`${escapeRegExp(name)}\\s*=\\s*["']([^"']+)["']`, "i"),
	);
	return match?.[1] ? decodeXmlEntities(match[1]) : "";
}

function resolveUrl(value: string, baseUrl: string): string {
	try {
		return new URL(decodeXmlEntities(value.trim()), baseUrl).href;
	} catch {
		return "";
	}
}

function parseDate(value: string): Date | null {
	if (!value.trim()) return null;
	const parsed = new Date(cleanText(value));
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function extractItemLink(block: string, baseUrl: string): string {
	// Atom 用 <link href="" rel="">，RSS 用 <link>text</link>
	for (const match of block.matchAll(/<link\b[^>]*>/gi)) {
		const tag = match[0];
		const href = extractAttribute(tag, "href");
		const rel = extractAttribute(tag, "rel").toLowerCase();
		if (href && rel !== "self") return resolveUrl(href, baseUrl);
	}
	const textLink = extractTag(block, ["link"]);
	if (textLink) return resolveUrl(cleanText(textLink), baseUrl);
	const guid = extractTag(block, ["guid", "id"]);
	return guid ? resolveUrl(cleanText(guid), baseUrl) : "";
}

function parseFeed(text: string, baseUrl: string): ParsedFeedItem[] {
	const blocks = Array.from(
		text.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi),
	).map((match) => match[2]);

	return blocks
		.map((block) => ({
			title: cleanText(extractTag(block, ["title"])),
			link: extractItemLink(block, baseUrl),
			description: cleanText(
				extractTag(block, [
					"description",
					"summary",
					"content:encoded",
					"content",
				]),
			).slice(0, 320),
			publishedAt: parseDate(
				extractTag(block, ["pubDate", "published", "updated", "date"]),
			),
		}))
		.filter((item) => item.title && item.link);
}

/* ── 快照读写 ───────────────────────────────────────────── */

function normalizeSiteUrl(url: string): string {
	return url
		.trim()
		.replace(/^https?:\/\//i, "")
		.replace(/^www\./i, "")
		.replace(/\/+$/, "")
		.toLowerCase();
}

async function readSnapshot(): Promise<Map<string, SnapshotSource>> {
	try {
		const raw = await readFile(SNAPSHOT_FILE, "utf8");
		const parsed = JSON.parse(raw) as Partial<Snapshot>;
		if (!Array.isArray(parsed.sources)) return new Map();
		return new Map(
			parsed.sources
				.filter(
					(source): source is SnapshotSource =>
						typeof source?.friendUrl === "string" &&
						typeof source.feedUrl === "string" &&
						Array.isArray(source.items),
				)
				.map((source) => [normalizeSiteUrl(source.friendUrl), source]),
		);
	} catch {
		// 首次运行没有快照，或文件损坏——当作空快照
		return new Map();
	}
}

async function writeSnapshot(records: FeedRecord[]): Promise<void> {
	// 只有显式同步（pnpm fcircle:sync）才允许写盘。
	// 页面构建走 cachedOnly 分支本来就不会调到这里，这层守卫是二重保险：
	// 防止将来有调用方误以 cachedOnly: false 跑构建，把工作区改脏。
	if (process.env.FRIENDS_FEED_WRITE_SNAPSHOT !== "1") return;

	const payload: Snapshot = {
		version: 1,
		sources: records
			.filter((record) => record.items.length > 0)
			.map((record) => ({
				friendUrl: record.friend.siteurl,
				feedUrl: record.feedUrl,
				items: record.items.map((item) => ({
					title: item.title,
					link: item.link,
					description: item.description,
					publishedAt: item.publishedAt?.toISOString() ?? null,
				})),
			})),
	};
	if (payload.sources.length === 0) return;
	const serialized = `${JSON.stringify(payload, null, 2)}\n`;
	try {
		if ((await readFile(SNAPSHOT_FILE, "utf8")) === serialized) return;
	} catch {
		// 没有旧文件，直接写
	}
	await mkdir(dirname(SNAPSHOT_FILE), { recursive: true });
	await writeFile(SNAPSHOT_FILE, serialized, "utf8");
}

/* ── 抓取 ───────────────────────────────────────────────── */

type FeedDocument = { url: string; text: string };

async function fetchText(
	url: string,
	accept: string,
): Promise<FeedDocument | null> {
	for (let attempt = 1; attempt <= FETCH_RETRY_ATTEMPTS; attempt += 1) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
		try {
			const response = await fetch(url, {
				signal: controller.signal,
				redirect: "follow",
				headers: {
					Accept: accept,
					"Cache-Control": "no-cache",
					// 部分站点会按 UA 拒绝非浏览器请求
					"User-Agent":
						"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
				},
			});
			if (response.ok) {
				const text = await response.text();
				return {
					url: response.url || url,
					text: text.slice(0, MAX_FEED_LENGTH),
				};
			}
			// 只对「可能是临时故障」的状态码重试
			const retryable =
				response.status === 408 ||
				response.status === 425 ||
				response.status === 429 ||
				response.status >= 500;
			if (!retryable) return null;
		} catch {
			// 网络错误 / 超时：走下面的退避重试
		} finally {
			clearTimeout(timeout);
		}
		if (attempt < FETCH_RETRY_ATTEMPTS) {
			await new Promise((resolve) =>
				setTimeout(resolve, FETCH_RETRY_DELAY_MS * attempt),
			);
		}
	}
	return null;
}

function findAlternateFeedUrls(html: string, siteUrl: string): string[] {
	const urls: string[] = [];
	for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
		const tag = match[0];
		const rel = extractAttribute(tag, "rel").toLowerCase();
		const type = extractAttribute(tag, "type").toLowerCase();
		const href = extractAttribute(tag, "href");
		if (!href || !rel.split(/\s+/).includes("alternate")) continue;
		if (
			type.includes("rss") ||
			type.includes("atom") ||
			/(?:rss|atom|feed|\.xml)/i.test(href)
		) {
			const resolved = resolveUrl(href, siteUrl);
			if (resolved) urls.push(resolved);
		}
	}
	return [...new Set(urls)];
}

async function tryFeedUrls(
	urls: string[],
): Promise<{ url: string; items: ParsedFeedItem[] } | null> {
	const results = await Promise.all(
		urls.map(async (url) => {
			const document = await fetchText(
				url,
				"application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8",
			);
			if (!document) return null;
			const items = parseFeed(document.text, document.url);
			return items.length > 0 ? { url: document.url, items } : null;
		}),
	);
	const successful = results.filter(
		(result): result is { url: string; items: ParsedFeedItem[] } =>
			result !== null,
	);
	if (successful.length === 0) return null;

	// 多个地址都成功时合并去重（同一篇文章可能出现在多个 feed 里）
	const seenLinks = new Set<string>();
	const items: ParsedFeedItem[] = [];
	for (const result of successful) {
		for (const item of result.items) {
			if (seenLinks.has(item.link)) continue;
			seenLinks.add(item.link);
			items.push(item);
		}
	}
	return { url: successful[0].url, items };
}

/** 抓单个友站的 feed：先试已知/常见地址，再退到首页里找 <link rel="alternate"> */
async function discoverFriendFeed(
	friend: FeedFriend,
	cachedFeedUrl?: string,
): Promise<{ url: string; items: ParsedFeedItem[] } | null> {
	const explicit = [cachedFeedUrl, friend.rss]
		.filter((value): value is string => Boolean(value))
		.map((feedUrl) => resolveUrl(feedUrl, friend.siteurl))
		.filter(Boolean);

	const candidates = explicit.length
		? explicit
		: DEFAULT_FEED_PATHS.map((path) => resolveUrl(path, friend.siteurl));
	const direct = await tryFeedUrls([...new Set(candidates)].filter(Boolean));
	if (direct) return direct;

	const homepage = await fetchText(
		friend.siteurl,
		"text/html, application/xhtml+xml;q=0.9",
	);
	if (!homepage) return null;
	const alternates = findAlternateFeedUrls(homepage.text, homepage.url);
	return alternates.length > 0 ? tryFeedUrls(alternates) : null;
}

async function mapWithConcurrency<T, R>(
	items: readonly T[],
	limit: number,
	task: (item: T) => Promise<R>,
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let nextIndex = 0;
	const worker = async () => {
		while (nextIndex < items.length) {
			const index = nextIndex;
			nextIndex += 1;
			results[index] = await task(items[index]);
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, () => worker()),
	);
	return results;
}

async function refreshFriendsFeed(
	friends: readonly FeedFriend[],
	cachedOnly: boolean,
): Promise<FriendsFeed> {
	const snapshot = await readSnapshot();

	const records = await mapWithConcurrency<FeedFriend, FeedRecord>(
		friends,
		FETCH_CONCURRENCY,
		async (friend) => {
			const cached = snapshot.get(normalizeSiteUrl(friend.siteurl));
			const fresh = cachedOnly
				? null
				: await discoverFriendFeed(friend, cached?.feedUrl);

			if (fresh) {
				return {
					friend,
					feedUrl: fresh.url,
					items: fresh.items.slice(0, MAX_ITEMS_PER_FRIEND),
					stale: false,
				};
			}

			// 抓不到：沿用快照里的旧数据（标 stale），没有快照就整个跳过
			if (cached) {
				return {
					friend,
					feedUrl: cached.feedUrl,
					items: cached.items
						.map((item) => ({
							title: item.title,
							link: item.link,
							description: item.description,
							publishedAt: item.publishedAt
								? parseDate(item.publishedAt)
								: null,
						}))
						.slice(0, MAX_ITEMS_PER_FRIEND),
					// 开发模式主动只读快照不算「抓取失败」，只有真的抓过且失败才是 stale
					stale: !cachedOnly,
				};
			}

			return { friend, feedUrl: "", items: [], stale: !cachedOnly };
		},
	);

	if (!cachedOnly) {
		// 写快照失败不应影响页面渲染
		await writeSnapshot(records).catch(() => {});
	}

	const items: FriendFeedItem[] = records
		.flatMap((record) =>
			record.items.map((item) => ({
				friendTitle: record.friend.title,
				friendUrl: record.friend.siteurl,
				avatar: record.friend.imgurl,
				title: item.title,
				link: item.link,
				description: item.description,
				publishedAt: item.publishedAt,
			})),
		)
		// 按时间倒序；没有时间的排到最后
		.sort((a, b) => {
			const at = a.publishedAt?.getTime() ?? 0;
			const bt = b.publishedAt?.getTime() ?? 0;
			return bt - at;
		});

	return {
		items,
		sources: records
			.filter((record) => record.items.length > 0)
			.map((record) => ({
				friendTitle: record.friend.title,
				friendUrl: record.friend.siteurl,
				feedUrl: record.feedUrl,
				itemCount: record.items.length,
				stale: record.stale,
			})),
		checkedCount: friends.length,
		freshSources: records.filter(
			(record) => !record.stale && record.items.length > 0,
		).length,
		staleCount: records.filter((record) => record.stale).length,
	};
}

const feedLoads = new Map<
	string,
	{ expiresAt: number; result: Promise<FriendsFeed> }
>();

/**
 * 读取朋友圈内容。
 *
 * - `cachedOnly: true` 时只读快照、完全不联网（开发模式用，秒开）；
 * - 同一进程内 5 分钟内的重复调用复用同一个 Promise，避免同一次构建抓多次。
 */
export function loadFriendsFeed(
	friends: readonly FeedFriend[],
	options: { cachedOnly?: boolean } = {},
): Promise<FriendsFeed> {
	const cachedOnly = Boolean(options.cachedOnly);

	// 只读快照不走内存缓存：读到的是本地 JSON（几 KB），成本可忽略；
	// 而缓存会让 `pnpm fcircle:sync` 之后页面仍是旧内容，开发时很迷惑。
	if (cachedOnly) return refreshFriendsFeed(friends, true);

	const key = `${cachedOnly}:${JSON.stringify(
		friends.map((friend) => [friend.siteurl, friend.rss, friend.title]),
	)}`;
	const now = Date.now();
	for (const [cachedKey, cached] of feedLoads) {
		if (cached.expiresAt <= now) feedLoads.delete(cachedKey);
	}
	const existing = feedLoads.get(key);
	if (existing) return existing.result;

	const result = refreshFriendsFeed(friends, cachedOnly).catch((error) => {
		feedLoads.delete(key);
		throw error;
	});
	feedLoads.set(key, { expiresAt: now + MEMORY_TTL_MS, result });
	return result;
}

/**
 * 本地快照是否已存在。
 *
 * 开发模式据此决定「只读快照」还是「真的去抓一次」：快照没有时若也强制只读，
 * 页面会永远空着，第一次体验很差。
 */
export function hasFriendsFeedSnapshot(): boolean {
	return existsSync(SNAPSHOT_FILE);
}

/** 按日期分组，供时间线渲染（今天 / 昨天 / 2026-11-28） */
export function groupFriendsFeedByDate(items: FriendFeedItem[]): Array<{
	label: string;
	date: Date | null;
	/** 距今多少天：0 = 今天，1 = 昨天，其余为正常日期 */
	relativeDays: number | null;
	items: FriendFeedItem[];
}> {
	const groups = new Map<
		string,
		{ date: Date | null; items: FriendFeedItem[] }
	>();
	for (const item of items) {
		const date = item.publishedAt ?? null;
		const label = date
			? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
			: "";
		const bucket = groups.get(label);
		if (bucket) bucket.items.push(item);
		else groups.set(label, { date, items: [item] });
	}
	// Map 的插入顺序已经跟随 items 的倒序，这里直接映射即可
	const now = new Date();
	const startOfToday = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate(),
	).getTime();
	return [...groups.entries()].map(([label, group]) => ({
		label,
		date: group.date,
		relativeDays: group.date
			? Math.round(
					(startOfToday -
						new Date(
							group.date.getFullYear(),
							group.date.getMonth(),
							group.date.getDate(),
						).getTime()) /
						86_400_000,
				)
			: null,
		items: group.items,
	}));
}
