import type { PageMeta } from "./pageMeta.ts";

export interface FcircleConfig extends PageMeta {
	/** 时间线最多展示多少条，默认 60 */
	maxItems?: number;
	/** 构建期抓取失败时是否沿用上次快照（本地快照，不入库），默认 true */
	useSnapshot?: boolean;
}

/** 校验并归一化后的朋友圈配置；`enable: false` 时解析结果为 null */
export interface ResolvedFcircleOptions {
	title: string;
	description: string;
	/** 时间线上限，正整数；0 表示不限 */
	maxItems: number;
	/** 是否允许沿用本地快照 */
	useSnapshot: boolean;
}
