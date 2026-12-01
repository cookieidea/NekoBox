/**
 * 友链申请审核。
 *
 * 从 GitHub Issue（由 `.github/ISSUE_TEMPLATE/friend-apply.yml` 生成）里
 * 解析字段，做三件事：
 *   1. 站点可访问性检查
 *   2. 反链检查——对方页面里必须出现本站域名
 *   3. 通过后写进内容仓 `data/friends.ts`
 *
 * 输出到 `$GITHUB_OUTPUT`：ok / reason / title，供 workflow 回帖与打标签。
 *
 *   node scripts/friends/apply.mjs
 *
 * 环境变量（workflow 传入）：
 *   ISSUE_BODY      Issue 正文（GitHub 表单生成的 `### 字段名\n\n值` 格式）
 *   SITE_DOMAIN     本站域名，用于反链检查，如 nekobox.cyou
 *   CONTENT_DIR     内容仓工作副本路径
 *   FORCE_BYPASS    "true" 时跳过反链检查（博主手动添加）
 */
import { appendFileSync, existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

const FETCH_TIMEOUT_MS = 10_000;
const MAX_BODY_LENGTH = 2_000_000;

const issueBody = process.env.ISSUE_BODY ?? "";
const siteDomain = (process.env.SITE_DOMAIN ?? "").trim().toLowerCase();
const contentDir = process.env.CONTENT_DIR ?? "";
const forceBypass = process.env.FORCE_BYPASS === "true";

function log(message) {
	console.log(`[friend-apply] ${message}`);
}

/** 把结果写进 GITHUB_OUTPUT，同时给人看 */
function report(ok, reason, extra = {}) {
	log(ok ? `✓ ${reason}` : `✗ ${reason}`);
	const outputFile = process.env.GITHUB_OUTPUT;
	if (!outputFile) return;
	const lines = [`ok=${ok}`, `reason=${reason.replace(/\n/g, " ")}`];
	for (const [key, value] of Object.entries(extra)) {
		lines.push(`${key}=${String(value ?? "").replace(/\n/g, " ")}`);
	}
	appendFileSync(outputFile, `${lines.join("\n")}\n`, "utf8");
}

/** 按 `### 标题` 切分 GitHub 表单正文 */
function parseIssueForm(body) {
	const fields = {};
	const pattern = /^###\s+(.+?)\s*$/gm;
	const matches = [...body.matchAll(pattern)];
	for (let index = 0; index < matches.length; index += 1) {
		const name = matches[index][1].trim();
		const start = matches[index].index + matches[index][0].length;
		const end = index + 1 < matches.length ? matches[index + 1].index : body.length;
		const value = body
			.slice(start, end)
			.replace(/^\s*_No response_\s*$/gim, "")
			.trim();
		fields[name] = value;
	}
	return fields;
}

/** 表单字段名是中文，按关键词取，避免改模板就崩 */
function pick(fields, ...keywords) {
	for (const [name, value] of Object.entries(fields)) {
		if (keywords.some((keyword) => name.includes(keyword))) return value;
	}
	return "";
}

async function fetchText(url, { html = false } = {}) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			signal: controller.signal,
			redirect: "follow",
			headers: {
				"user-agent": "Mozilla/5.0 (compatible; ShironeFriendCheck/1.0)",
				accept: html
					? "text/html,application/xhtml+xml"
					: "*/*",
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

function safeUrl(raw) {
	const value = String(raw ?? "").trim();
	if (!value) return "";
	try {
		return new URL(value.startsWith("http") ? value : `https://${value}`).href;
	} catch {
		return "";
	}
}

/** 定位内容仓的 friends.ts */
async function resolveTargetFile() {
	const candidates = [
		contentDir ? join(contentDir, "data/friends.ts") : "",
		join(projectRoot, "src/data/friends.ts"),
	].filter(Boolean);
	for (const candidate of candidates) {
		if (existsSync(candidate)) return candidate;
	}
	throw new Error(`找不到 friends.ts（试过：${candidates.join("、")}）`);
}

/** 在 `friendData` 数组末尾插入一条 */
function insertFriend(source, entry) {
	const marker = "export const friendsData: FriendItem[] = [";
	const start = source.indexOf(marker);
	if (start === -1) throw new Error("friends.ts 里找不到 friendsData 数组声明");

	const bodyStart = start + marker.length;
	const end = source.indexOf("];", bodyStart);
	if (end === -1) throw new Error("friends.ts 里找不到数组结束标记 `];`");

	const entrySource = [
		"\t{",
		`\t\tid: ${entry.id},`,
		`\t\ttitle: ${JSON.stringify(entry.title)},`,
		`\t\timgurl: ${JSON.stringify(entry.imgurl)},`,
		`\t\tdesc: ${JSON.stringify(entry.desc)},`,
		`\t\tsiteurl: ${JSON.stringify(entry.siteurl)},`,
		entry.rss ? `\t\trss: ${JSON.stringify(entry.rss)},` : "",
		`\t\ttags: ${JSON.stringify(entry.tags)},`,
		"\t},",
	]
		.filter(Boolean)
		.join("\n");

	const existing = source.slice(bodyStart, end).replace(/\s+$/, "");
	const before = existing ? `${existing}\n` : "";
	return `${source.slice(0, bodyStart)}\n${before}${entrySource}\n${source.slice(end)}`;
}

async function main() {
	if (!issueBody.trim() && !forceBypass) {
		return report(false, "没有拿到 Issue 正文，无法解析");
	}

	const fields = parseIssueForm(issueBody);
	const title = pick(fields, "站点名称", "名称", "title").trim();
	const siteurl = safeUrl(pick(fields, "站点链接", "链接", "siteurl"));
	const imgurl = safeUrl(pick(fields, "头像", "imgurl"));
	const desc = pick(fields, "描述", "desc").replace(/\s+/g, " ").trim();
	const rss = safeUrl(pick(fields, "RSS", "Atom", "feed"));
	const tags = pick(fields, "标签", "tags")
		.split(/[,，]/)
		.map((tag) => tag.trim())
		.filter(Boolean);

	if (!title) return report(false, "站点名称为空，请检查表单是否填写完整");
	if (!siteurl) return report(false, "站点链接无效，请填完整 URL（含 https://）");
	if (!imgurl) return report(false, "头像链接无效，请填完整 URL");
	if (!desc) return report(false, "描述为空，请一句话介绍你的站点");

	// 1) 站点可访问性
	const site = await fetchText(siteurl, { html: true });
	if (!site) return report(false, `站点无法访问：${siteurl}`);

	// 2) 反链检查
	if (!forceBypass) {
		if (!siteDomain) {
			return report(false, "系统未配置 SITE_DOMAIN，无法做反链检查");
		}
		const haystack = site.text.toLowerCase();
		if (!haystack.includes(siteDomain)) {
			return report(
				false,
				`没有在 ${siteurl} 找到 ${siteDomain} 的链接。请先在你的站点加上友链后再提交。`,
			);
		}
	}

	// 3) 写入
	const targetFile = await resolveTargetFile();
	const original = await readFile(targetFile, "utf8");

	if (original.includes(`"${siteurl}"`)) {
		return report(false, `该站点已经在友链列表里：${siteurl}`, { title });
	}

	const ids = [...original.matchAll(/\bid:\s*(\d+)/g)].map((m) => Number(m[1]));
	const nextId = (ids.length > 0 ? Math.max(...ids) : 0) + 1;

	await writeFile(
		targetFile,
		insertFriend(original, {
			id: nextId,
			title,
			imgurl,
			desc,
			siteurl,
			rss,
			tags,
		}),
		"utf8",
	);

	report(true, `已添加友链：${title}（id=${nextId}）`, {
		title,
		siteurl,
		hasRss: rss ? "yes" : "no",
		bypass: forceBypass ? "yes" : "no",
	});
}

main().catch((error) => {
	report(false, `处理失败：${error?.message ?? error}`);
	process.exitCode = 1;
});
