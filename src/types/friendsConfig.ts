import type { PageMeta } from "./pageMeta.ts";

/**
 * 友链申请面板的配置。
 *
 * 面板展示三部分：本站信息（供申请者复制）、三步申请流程、友链规则。
 * 邮箱与 Issue 链接都填了才显示对应入口；两个都不填则整个面板隐藏。
 */
export interface FriendsApplyConfig {
	/** 是否显示申请面板，默认 true（但两个入口都为空时自动隐藏）。 */
	enable?: boolean;
	/** 接收申请的邮箱，点击可直接 mailto。留空则只显示 Issue 入口。 */
	email?: string;
	/** GitHub Issue 新建链接，留空则只显示邮箱入口。 */
	issueUrl?: string;
	/** 本站网页截图地址（可选）。 */
	screenshot?: string;
	/** RSS 订阅地址，默认 /rss.xml。 */
	rss?: string;
	/** 友链小规则的条目列表，为空时使用内置默认文案。 */
	notes?: string[];
}

export interface FriendsConfig extends PageMeta {
	/** 每页条数；省略或无效值回退 12。 */
	pageSize?: number;
	/** 友链申请面板。 */
	apply?: FriendsApplyConfig;
}

/** 归一化后的申请面板配置；不显示时返回 null。 */
export interface ResolvedFriendsApplyOptions {
	email: string;
	issueUrl: string;
	screenshot: string;
	rss: string;
	notes: readonly string[];
}
