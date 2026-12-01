import type {
	FcircleConfig,
	ResolvedFcircleOptions,
} from "../types/fcircleConfig.ts";
import { withUserConfig } from "../utils/config-overlay.ts";

/**
 * 朋友圈：聚合友链站点的最新文章。
 *
 * 抓取发生在构建期，结果写入 `src/data/friends-feed-snapshot.json`——
 * 该文件只存在于本地（已加入 .gitignore），不进仓库。
 */
export const fcircleConfig: FcircleConfig = withUserConfig("fcircle", {
	enable: false,
	title: "$t:fcircle",
	description: "$t:fcircleDescription",
	maxItems: 60,
	useSnapshot: true,
});

/** 时间线默认上限 */
const DEFAULT_MAX_ITEMS = 60;

/**
 * 校验并归一化朋友圈配置。
 *
 * 关闭时返回 null，消费页面据此短路 `Astro.redirect("/404/")`，
 * 不产生任何 DOM、请求或快照读取——符合零额外负担原则。
 */
export function resolveFcircleOptions(
	config: FcircleConfig,
): ResolvedFcircleOptions | null {
	if (!config.enable) return null;

	const raw = config.maxItems;
	const maxItems =
		typeof raw === "number" && Number.isFinite(raw) && raw >= 0
			? Math.floor(raw)
			: DEFAULT_MAX_ITEMS;

	return {
		title: String(config.title ?? "").trim(),
		description: String(config.description ?? "").trim(),
		maxItems,
		useSnapshot: config.useSnapshot !== false,
	};
}
