/**
 * 订阅源数据源（内容仓版本，会覆盖主题仓的同名文件）
 *
 * 与「友链」的区别：
 * - 友链（`friends.ts`）：双向互换，展示在 /friends/，也会进朋友圈
 * - 订阅源（本文件）：单向订阅，只进朋友圈，不需要对方回加你
 *
 * 友站没有 RSS 时，用订阅源可以直接补一条 Feed 进来。
 * 填法：往下面的数组里加对象即可，只需要 title 和 feedUrl 两个必填字段。
 *
 *   {
 *     title: "某人的博客",
 *     feedUrl: "https://example.com/rss.xml",
 *     siteurl: "https://example.com/",   // 可选
 *     imgurl: "https://example.com/avatar.png",  // 可选
 *     tags: ["技术"],                     // 可选
 *     weight: 10,                        // 可选，越大越靠前
 *   }
 */

export interface SubscriptionItem {
	/** 站点/作者名称 */
	title: string;
	/** RSS / Atom / JSON Feed 地址 */
	feedUrl: string;
	/** 主页地址（可选，留空时从 feed 推断） */
	siteurl?: string;
	/** 头像或图标（可选，留空时回退 favicon） */
	imgurl?: string;
	/** 描述或备注（可选） */
	desc?: string;
	/** 分类标签（可选） */
	tags?: string[];
	/** 权重，越大越靠前（可选） */
	weight?: number;
	/** 是否启用，默认 true */
	enabled?: boolean;
}

export const subscriptions: readonly SubscriptionItem[] = [];

/** 取启用中的订阅源，按权重降序 */
export function getEnabledSubscriptions(): SubscriptionItem[] {
	return subscriptions
		.filter((item) => item.enabled !== false && item.feedUrl.trim() !== "")
		.map((item, index) => ({ item, index }))
		.sort((a, b) => {
			const weightDiff = (b.item.weight ?? 0) - (a.item.weight ?? 0);
			return weightDiff !== 0 ? weightDiff : a.index - b.index;
		})
		.map(({ item }) => item);
}
