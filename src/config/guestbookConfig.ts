import type { GuestbookConfig } from "../types/guestbookConfig.ts";
import { withUserConfig } from "../utils/config-overlay.ts";

/**
 * 留言板：没有独立后端，复用评论组件挂在一个虚拟路径 /guestbook/ 上，
 * 与文章评论互不干扰。
 */
export const guestbookConfig: GuestbookConfig = withUserConfig("guestbook", {
	enable: true,
	title: "$t:guestbook",
	description: "$t:guestbookDescription",
});
