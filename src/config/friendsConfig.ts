import type {
	FriendsConfig,
	ResolvedFriendsApplyOptions,
} from "../types/friendsConfig.ts";
import { withUserConfig } from "../utils/config-overlay.ts";

export const friendsConfig: FriendsConfig = withUserConfig("friends", {
	enable: true,
	title: "$t:friends",
	description: "$t:friendsBanner",
	/** 页面每页条数（正整数），默认 12；省略或无效值回退 12。 */
	pageSize: 12,
	apply: {
		enable: true,
		email: "",
		issueUrl: "",
		screenshot: "",
		rss: "/rss.xml",
		notes: [],
	},
});

/** 申请面板默认展示的友链规则（配置里 notes 为空时使用）。 */
const DEFAULT_APPLY_NOTES = [
	"先互换：把本站加到你的友链页，再把你的站点信息发给我。",
	"不看门槛：不要求流量、建站时间和更新频率，个人小站都欢迎。",
	"基本要求：站点能正常访问、有自己的内容；纯广告与采集站不加。",
	"链接维护：长期打不开或域名失效时可能先移除，恢复后告知即可。",
];

/**
 * 校验并归一化友链申请面板配置。
 *
 * 关闭、或邮箱与 Issue 链接都为空时返回 null —— 此时不渲染任何面板 DOM。
 */
export function resolveFriendsApplyOptions(
	config: FriendsConfig,
): ResolvedFriendsApplyOptions | null {
	const apply = config.apply;
	if (!apply || apply.enable === false) return null;

	const email = String(apply.email ?? "").trim();
	const issueUrl = String(apply.issueUrl ?? "").trim();
	if (!email && !issueUrl) return null;

	const notes =
		Array.isArray(apply.notes) && apply.notes.length > 0
			? apply.notes.map((note) => String(note).trim()).filter(Boolean)
			: DEFAULT_APPLY_NOTES;

	return {
		email,
		issueUrl,
		screenshot: String(apply.screenshot ?? "").trim(),
		rss: String(apply.rss ?? "/rss.xml").trim() || "/rss.xml",
		notes,
	};
}
