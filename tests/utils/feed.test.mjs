import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";

/**
 * `feed.ts` 依赖 `@utils/*`、`@i18n/*` 等 tsconfig 路径别名和 `astro:content`。
 * `node --test` 不读取 tsconfig，也不认识 Astro 虚拟模块，因此这里注册最小的
 * resolve/load 钩子：
 * - 把路径别名映射到 `src/`，并补齐 `.ts` / `.mjs` 扩展名；
 * - 用 esbuild 转译 TS（Node 的 strip-only 模式不支持 `enum`）；
 * - 用空实现替换 `astro:content`，本测试只调用不读取集合的 `buildAtomXml`。
 */
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

const aliasPrefixes = [
	["@i18n/", "src/i18n/"],
	["@utils/", "src/utils/"],
	["@components/", "src/components/"],
	["@layouts/", "src/layouts/"],
	["@constants/", "src/constants/"],
	["@assets/", "src/assets/"],
	["@/", "src/"],
];

function resolveSource(basePath) {
	const candidates = [
		basePath,
		`${basePath}.ts`,
		`${basePath}.mjs`,
		`${basePath}.js`,
		path.join(basePath, "index.ts"),
		path.join(basePath, "index.mjs"),
	];
	return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier === "astro:content") {
			return { url: "astro:content", shortCircuit: true };
		}
		for (const [prefix, target] of aliasPrefixes) {
			if (!specifier.startsWith(prefix)) continue;
			const source = resolveSource(
				path.join(repoRoot, target + specifier.slice(prefix.length)),
			);
			assert.ok(source, `unresolved import alias: ${specifier}`);
			return { url: pathToFileURL(source).href, shortCircuit: true };
		}
		return nextResolve(specifier, context);
	},
	load(url, context, nextLoad) {
		if (url === "astro:content") {
			return {
				format: "module",
				source: "export async function getCollection() { return []; }",
				shortCircuit: true,
			};
		}
		if (url.startsWith("file:") && /\.tsx?$/.test(url)) {
			const filename = fileURLToPath(url);
			const source = transformSync(readFileSync(filename, "utf8"), {
				loader: filename.endsWith(".tsx") ? "tsx" : "ts",
				format: "esm",
				target: "node22",
				sourcefile: filename,
			}).code;
			return { format: "module", source, shortCircuit: true };
		}
		return nextLoad(url, context);
	},
});

const { buildAtomXml } = await import("../../src/utils/feed.ts");

const earlier = new Date("2024-01-02T03:04:05.000Z");
const later = new Date("2025-06-07T08:09:10.000Z");

function makeItem(id, updated) {
	return {
		id,
		title: `Post ${id}`,
		link: `https://example.com/posts/${id}/`,
		pubDate: new Date("2024-01-01T00:00:00.000Z"),
		updated,
		description: `Summary ${id}`,
		contentHtml: `<p>Content ${id}</p>`,
		tags: [],
		isEncrypted: false,
	};
}

test("buildAtomXml uses the latest Date for <updated> without throwing", () => {
	const options = {
		title: "Example Feed",
		subtitle: "Posts from the example site",
		lang: "en",
		author: "Example Author",
		siteUrl: "https://example.com/",
		feedUrl: "https://example.com/atom.xml",
		// 较早的放前面，确保取的是最大值而不是第一项。
		items: [makeItem("earlier", earlier), makeItem("later", later)],
	};

	let xml;
	assert.doesNotThrow(() => {
		xml = buildAtomXml(options);
	});

	// 回归点：曾把 Date 比较改成 Math.max，日期被转成 number 后这里会抛
	// `toISOString is not a function`。feed 级 <updated> 必须是较晚的时间。
	const feedUpdated = xml.match(/^ {2}<updated>([^<]+)<\/updated>$/m)?.[1];
	assert.ok(feedUpdated, "feed-level <updated> must be present");
	assert.equal(feedUpdated, later.toISOString());
	assert.equal(new Date(feedUpdated).toISOString(), later.toISOString());
	assert.notEqual(feedUpdated, "null");

	// 每个 entry 的 <updated> 仍保留自己的时间。
	assert.ok(xml.includes(`<updated>${later.toISOString()}</updated>`));
	assert.ok(xml.includes(`<updated>${earlier.toISOString()}</updated>`));
	assert.ok(!xml.includes("<updated>null</updated>"));
	assert.ok(!xml.includes("<updated></updated>"));
});
