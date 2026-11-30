import type { PageMeta } from "./pageMeta.ts";

export interface FcircleConfig extends PageMeta {
	/** 时间线最多展示多少条，默认 60 */
	maxItems?: number;
	/** 构建期抓取失败时是否沿用上次快照（本地快照，不入库），默认 true */
	useSnapshot?: boolean;
}
