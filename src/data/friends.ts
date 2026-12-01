/**
 * 友情链接数据源
 * 用于 /friends/ 页面展示
 */

export interface FriendItem {
	id: number;
	title: string;
	imgurl: string;
	desc: string;
	siteurl: string;
	tags: string[];
	/**
	 * 可选：该站的 RSS/Atom 地址。
	 *
	 * 只有填了才会进朋友圈——留空不会做任何探测（友站多是 SPA，
	 * 逐个探测常见路径只会白白拖长同步时间）。
	 * 对方确实没有 RSS 时，改用 data/subscriptions.ts 单独订阅。
	 */
	rss?: string;
}

export const friendsData: FriendItem[] = [
	{
		id: 1,
		title: "NekoBox-DDNet",
		imgurl: "https://tee.nekoboxmc.top/brand/cookie-512.png",
		desc: "DDNet社区服务器",
		siteurl: "https://tee.nekoboxmc.top/",
		tags: ["DDNet", "服务器"],
	},
	{
		id: 2,
		title: "XMJ的小窝",
		imgurl:
			"https://q.qlogo.cn/headimg_dl?dst_uin=3078780148&spec=640&img_type=jpg",
		desc: "个人主页",
		siteurl: "https://im.xmjjs.top/",
		tags: ["个人主页"],
	},
];

export function getFriendsList(): FriendItem[] {
	return friendsData;
}

export function getShuffledFriendsList(): FriendItem[] {
	const shuffled = [...friendsData];
	for (let i = shuffled.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
	}
	return shuffled;
}
