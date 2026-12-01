/**
 * 订阅源自动添加。
 *
 * 只做三件事：嗅探 feed 地址 → 抓取标题/描述/图标 → 写进 data/subscriptions.ts。
 *
 *   node scripts/subscriptions/add.mjs --url https://example.com/
 *   node scripts/subscriptions/add.mjs --url https://example.com/rss.xml --title "某某的博客"
 *
 * 输入可以是主页（会自动找 <link rel="alternate"> 或试常见路径），
 * 也可以直接是 feed 地址。重复添加会被检测并跳过。
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

/** 请求超时：嗅探和抓取都用这个上限 */
const FETCH_TIMEOUT_MS = 8000;
/** 单个响应体上限，防止抓到超大页面 */
const MAX_BODY_LENGTH = 1_500_000;

/** 主页没有 alternate 链接时按顺序试这些路径 */
const COMMON_FEED_PATHS = [
	"rss.xml",
	"feed.xml",
	"atom.xml",
	"index.xml",
	"feed/",
	"rss/",
	"?feed=rss2",
];

const args = process.argv.slice(2);

/** 解析 `--key value` 或 `--key=value` */
function readArg(name) {
	for (let index = 0; index < args.length; index += 1) {
		const current = args[index];
		if (current === `--${name}`) return args[index + 1] ?? "";
		if (current.startsWith(`--${name}=`)) return current.slice(name.length + 3);
	}
	return "";
}

function log(message) {
	console.log(`[feed-subscribe] ${message}`);
}

function fail(message) {
	console.error(`[feed-subscribe] ✗ ${message}`);
	process.exit(1);
}

async function fetchText(url) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			signal: controller.signal,
			redirect: "follow",
			headers: {
				// 部分站点会拒绝没有 UA 的请求
				"user-agent": "Mozilla/5.0 (compatible; ShironeFeedSubscribe/1.0)",
				accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8",
			},
		});
		if (!response.ok) return null;
		const text = await response.text();
		return { url: response.url || url, text: text.slice(0, MAX_BODY_LENGTH) };
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

/** 从 HTML 里找 feed 的 alternate 链接 */
function findAlternateLink(html, baseUrl) {
	const linkPattern = /<link\b[^>]*>/gi;
	for (const tag of html.match(linkPattern) ?? []) {
		const rel = /rel\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? "";
		if (!rel.includes("alternate")) continue;
		const type = /type\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? "";
		if (!/(rss|atom|json)\+?xml|feed\+json/.test(type)) continue;
		const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
		if (!href) continue;
		try {
			return new URL(href, baseUrl).href;
		} catch {
			continue;
		}
	}
	return "";
}

/** 判断一段文本是不是 feed（避免把 HTML 页面当成 feed） */
function looksLikeFeed(text) {
	return /<rss\b|<feed\b|<rdf:RDF|"version"\s*:\s*"https:\/\/jsonfeed\.org/i.test(
		text.slice(0, 2000),
	);
}

/** 解码 XML 实体（够用即可） */
function decodeEntities(text) {
	return text
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&amp;/g, "&")
		.trim();
}

/** 从 feed 里取标题 / 描述 / 站点链接 / 图标 */
function parseFeedMeta(text) {
	const head = text.slice(0, 20_000);

	const channelTitle =
		/<channel\b[^>]*>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ??
		/<feed\b[^>]*>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ??
		/"title"\s*:\s*"([^"]+)"/i.exec(head)?.[1] ??
		"";

	const description =
		/<channel\b[^>]*>[\s\S]*?<description[^>]*>([\s\S]*?)<\/description>/i.exec(head)?.[1] ??
		/<feed\b[^>]*>[\s\S]*?<subtitle[^>]*>([\s\S]*?)<\/subtitle>/i.exec(head)?.[1] ??
		/"description"\s*:\s*"([^"]+)"/i.exec(head)?.[1] ??
		"";

	const siteUrl =
		/<channel\b[^>]*>[\s\S]*?<link[^>]*>([\s\S]*?)<\/link>/i.exec(head)?.[1] ??
		/<feed\b[^>]*>[\s\S]*?<link[^>]*href\s*=\s*["']([^"']+)["']/i.exec(head)?.[1] ??
		/"home_page_url"\s*:\s*"([^"]+)"/i.exec(head)?.[1] ??
		"";

	const icon =
		/<icon[^>]*>([\s\S]*?)<\/icon>/i.exec(head)?.[1] ??
		/<logo[^>]*>([\s\S]*?)<\/logo>/i.exec(head)?.[1] ??
		/"icon"\s*:\s*"([^"]+)"/i.exec(head)?.[1] ??
		"";

	const clean = (value) => decodeEntities(String(value ?? "")).replace(/\s+/g, " ").trim();
	const safeUrl = (value) => {
		const raw = clean(value);
		if (!raw) return "";
		try {
			return new URL(raw).href;
		} catch {
			return "";
		}
	};

	return {
		title: clean(channelTitle),
		description: clean(description).slice(0, 160),
		siteurl: safeUrl(siteUrl),
		imgurl: safeUrl(icon),
	};
}

/** 嗅探出真正的 feed 地址 */
async function resolveFeedUrl(input) {
	const trimmed = input.trim();
	if (!trimmed) fail("缺少 --url");

	let target;
	try {
		target = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
	} catch {
		fail(`不是有效地址：${trimmed}`);
	}

	// 1) 直接当 feed 试
	const direct = await fetchText(target.href);
	if (direct && looksLikeFeed(direct.text)) {
		return { feedUrl: direct.url, feedText: direct.text, baseUrl: target.origin };
	}

	// 2) 当主页，找 alternate 链接
	if (direct?.text) {
		const alternate = findAlternateLink(direct.text, direct.url);
		if (alternate) {
			const feed = await fetchText(alternate);
			if (feed && looksLikeFeed(feed.text)) {
				return { feedUrl: feed.url, feedText: feed.text, baseUrl: target.origin };
			}
		}
	}

	// 3) 试常见路径
	for (const path of COMMON_FEED_PATHS) {
		const candidate = new URL(path, target.origin + "/").href;
		const feed = await fetchText(candidate);
		if (feed && looksLikeFeed(feed.text)) {
			return { feedUrl: feed.url, feedText: feed.text, baseUrl: target.origin };
		}
	}

	fail(`没能从 ${target.href} 找到 RSS/Atom/JSON Feed`);
}

/** 定位要写入的文件：优先内容仓的 data/subscriptions.ts */
async function resolveTargetFile() {
	const contentDir = process.env.CONTENT_DIR ?? "";
	const candidates = [
		contentDir ? join(contentDir, "data/subscriptions.ts") : "",
		join(projectRoot, "src/data/subscriptions.ts"),
	].filter(Boolean);

	for (const candidate of candidates) {
		if (existsSync(candidate)) return candidate;
	}
	fail(`找不到 subscriptions.ts（试过：${candidates.join("、")}）`);
}

/** 把一条记录插进 `export const subscriptions = [ ... ]` 的数组末尾 */
function insertEntry(source, entry) {
	const marker = "export const subscriptions: readonly SubscriptionItem[] = [";
	const start = source.indexOf(marker);
	if (start === -1) fail("subscriptions.ts 结构不符合预期，找不到数组声明");

	const bodyStart = start + marker.length;
	const end = source.indexOf("];", bodyStart);
	if (end === -1) fail("subscriptions.ts 里找不到数组结束标记 `];`");

	const existing = source.slice(bodyStart, end);
	const indent = "\t";
	const entrySource = [
		`${indent}{`,
		`${indent}\ttitle: ${JSON.stringify(entry.title)},`,
		`${indent}\tfeedUrl: ${JSON.stringify(entry.feedUrl)},`,
		entry.siteurl ? `${indent}\tsiteurl: ${JSON.stringify(entry.siteurl)},` : "",
		entry.imgurl ? `${indent}\timgurl: ${JSON.stringify(entry.imgurl)},` : "",
		entry.desc ? `${indent}\tdesc: ${JSON.stringify(entry.desc)},` : "",
		entry.tags?.length ? `${indent}\ttags: ${JSON.stringify(entry.tags)},` : "",
		`${indent}},`,
	]
		.filter(Boolean)
		.join("\n");

	const trimmedExisting = existing.replace(/\s+$/, "");
	const before = trimmedExisting ? `${trimmedExisting}\n` : "";
	return `${source.slice(0, bodyStart)}\n${before}${entrySource}\n${source.slice(end)}`;
}

async function main() {
	const input = readArg("url");
	const resolved = await resolveFeedUrl(input);
	const meta = parseFeedMeta(resolved.feedText);

	const title = readArg("title").trim() || meta.title;
	if (!title) fail("没能自动识别标题，请用 --title 指定");

	const entry = {
		title,
		feedUrl: resolved.feedUrl,
		siteurl: readArg("siteurl").trim() || meta.siteurl || new URL(resolved.feedUrl).origin,
		imgurl: readArg("avatar").trim() || meta.imgurl,
		desc: readArg("desc").trim() || meta.description,
		tags: readArg("tags")
			.split(",")
			.map((tag) => tag.trim())
			.filter(Boolean),
	};

	const targetFile = await resolveTargetFile();
	const original = await readFile(targetFile, "utf8");

	if (original.includes(JSON.stringify(entry.feedUrl)) || original.includes(`"${entry.feedUrl}"`)) {
		log(`该地址已在列表里，跳过：${entry.feedUrl}`);
		return;
	}

	await writeFile(targetFile, insertEntry(original, entry), "utf8");

	log(`✓ 已添加 ${entry.title}`);
	log(`  feed: ${entry.feedUrl}`);
	if (entry.siteurl) log(`  site: ${entry.siteurl}`);
	if (entry.desc) log(`  desc: ${entry.desc}`);
	log(`  写入: ${targetFile}`);
	log("提交后等下一次 fcircle 同步即可出现在 /fcircle/。");
}

main().catch((error) => {
	fail(error?.message ?? String(error));
});
