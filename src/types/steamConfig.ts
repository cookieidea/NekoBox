/**
 * Steam 游戏库同步配置的类型定义。
 *
 * 设计原则与番剧同步一致（见 `docs/remote-data-system.md`）：
 * - 外部请求只发生在显式的 `pnpm steam:sync` 阶段，页面渲染与默认构建不联网；
 * - 凭据（Steam API Key）只通过环境变量注入同步进程，绝不进入客户端代码或 Git；
 * - 同步结果落成本地快照，快照缺失时页面静默跳过，不影响构建。
 */

export type SteamSortBy = "playtime" | "name" | "lastPlayed";

/** 同步条目允许的展示状态，与 GameItem.status 保持一致 */
export type SteamDefaultStatus =
	| "playing"
	| "completed"
	| "backlog"
	| "wishlist";

export interface SteamSyncConfig {
	/** 快照超过多少天视为过期，`--if-stale` 时会重新拉取 */
	staleAfterDays?: number;
	/** 是否包含免费游戏 */
	includeFreeGames?: boolean;
	/** 最多同步多少款，0 表示不限 */
	maxGames?: number;
	/** 只同步这些 appId；非空时优先于排除项 */
	includeAppIds?: number[];
	/** 按 appId 排除 */
	excludeAppIds?: number[];
	/** 按游戏名排除（精确匹配，忽略大小写） */
	excludeGames?: string[];
}

export interface SteamDisplayConfig {
	/** 是否展示游玩时长 */
	showHours?: boolean;
	/** 排序方式 */
	sortBy?: SteamSortBy;
	/** 最多展示多少款，0 表示不限 */
	maxDisplay?: number;
}

export interface SteamDetailsConfig {
	/** 是否抓取商店详情（介绍、类型、分类、开发商、发布日期） */
	enabled?: boolean;
	/** 最多为前 N 款补全详情（0 表示全部）；按排序后的顺序取 */
	maxGames?: number;
	/** 相邻请求间隔（毫秒），避免触发商店接口频率限制 */
	delayMs?: number;
	/** 详情语言，例如 schinese / english / japanese */
	language?: string;
	/**
	 * 查询地区码（Steam 的 cc 参数），默认 "cn"。
	 * 国区独占的游戏（如「派对之星」）只有在 cc=cn 时才返回详情；
	 * 若该地区查不到，会自动回退到「不指定地区」再试一次。
	 */
	countryCode?: string;
}

export interface SteamStatusRulesConfig {
	/** 判定「已通关」用：所有成就都解锁才算通关 */
	completedByAchievements?: boolean;
	/** 超过这么多天没玩就归入 backlog；0 表示不启用该规则 */
	backlogAfterDays?: number;
	/** 是否把愿望单（未购买）也拉进来，标记为 wishlist */
	includeWishlist?: boolean;
}

export interface SteamSnapshotConfig {
	/** 快照目录（相对项目根），默认 `src/data/steam-snapshots` */
	directory?: string;
	/** 快照文件名，默认 `steam.json` */
	file?: string;
}

export interface SteamConfig {
	/** 总开关：关闭时不读快照、不向游戏页注入任何 Steam 条目 */
	enable: boolean;
	/** 存放 SteamID64 的环境变量名 */
	steamIdEnv?: string;
	/** 存放 Steam Web API Key 的环境变量名 */
	apiKeyEnv?: string;
	sync?: SteamSyncConfig;
	/** 同步条目落到的分类 key，需存在于 games.yaml 的 categories 中 */
	defaultCategory?: string;
	/** 同步条目的初始状态 */
	defaultStatus?: SteamDefaultStatus;
	display?: SteamDisplayConfig;
	details?: SteamDetailsConfig;
	/** 状态规则：通关 / 吃灰 / 愿望单如何判定 */
	statusRules?: SteamStatusRulesConfig;
	snapshot?: SteamSnapshotConfig;
}

/** 归一化后的只读选项，供页面与同步脚本共用 */
export interface ResolvedSteamOptions {
	enable: boolean;
	steamIdEnv: string;
	apiKeyEnv: string;
	snapshot: {
		directory: string;
		file: string;
		/** 绝对或相对项目根的完整路径 */
		filePath: string;
	};
	sync: Required<SteamSyncConfig>;
	defaultCategory: string;
	defaultStatus: SteamDefaultStatus;
	display: Required<SteamDisplayConfig>;
	details: Required<SteamDetailsConfig>;
	statusRules: Required<SteamStatusRulesConfig>;
}
