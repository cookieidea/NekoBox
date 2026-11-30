import type { FcircleConfig } from "../types/fcircleConfig.ts";
import { withUserConfig } from "../utils/config-overlay.ts";

/**
 * 朋友圈：聚合友链站点的最新文章。
 *
 * 抓取发生在构建期，结果写入 `src/data/friends-feed-snapshot.json`——
 * 该文件只存在于本地（已加入 .gitignore），不进仓库。
 */
export const fcircleConfig: FcircleConfig = withUserConfig("fcircle", {
	enable: true,
	title: "$t:fcircle",
	description: "$t:fcircleDescription",
	maxItems: 60,
	useSnapshot: true,
});
